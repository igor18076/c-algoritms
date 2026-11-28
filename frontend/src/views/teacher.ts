// Панель преподавателя: статистика, таблица «студенты × задачи», просмотр решений, CSV, рейтинг.
import { api } from '../api/api';
import {
  CELL_STATUS_COLOR,
  CELL_STATUS_LABEL,
  EXECUTION_STATUS_LABEL,
  type Cell,
  type DashboardView,
  type ProblemCell,
  type StudentRow,
  type SubmissionView,
} from '../api/types';
import { openModal } from '../core/modal';
import { navigate } from '../core/router';
import { setSession } from '../core/session';
import { syncThemeButtons } from '../core/theme';
import { toast, toastFromError } from '../core/toast';
import { buildTopbar } from '../core/topbar';
import { el, escapeHtml, formatDate, formatNumber } from '../core/utils';

// Polling-интервал (мс).
const POLL_INTERVAL = 4000;

export async function renderTeacher(root: HTMLElement): Promise<void> {
  let me;
  try {
    me = await api.me();
  } catch {
    navigate('/login');
    return;
  }
  if (me.role !== 'Teacher') {
    navigate(me.role === 'Student' ? '/student' : '/login');
    return;
  }
  setSession(me);

  const app = el('div', { className: 'app teacher' });
  const topbar = buildTopbar({
    title: 'Панель преподавателя',
    subtitle: 'мониторинг группы',
    onHome: () => navigate('/teacher'),
  });
  app.appendChild(topbar.bar);

  const body = el('div', { className: 'teacher__body' });
  app.appendChild(body);
  root.appendChild(app);

  // Панель инструментов.
  const toolbar = el('div', { className: 'teacher__toolbar' });
  const refreshBtn = el('button', { className: 'btn btn--primary', text: '↻ Обновить' });
  refreshBtn.addEventListener('click', () => void load(true));

  const exportBtn = el('button', { className: 'btn btn--ghost', text: '⬇ Выгрузить CSV' });
  exportBtn.addEventListener('click', () => downloadCsv());

  const ratingSwitch = buildRatingSwitch();

  const updated = el('span', { className: 'muted', style: 'font-size:12px;' });

  toolbar.appendChild(refreshBtn);
  toolbar.appendChild(exportBtn);
  toolbar.appendChild(el('span', { className: 'spacer' }));
  toolbar.appendChild(ratingSwitch);
  toolbar.appendChild(updated);
  body.appendChild(toolbar);

  // Статистика.
  const statsWrap = el('div');
  body.appendChild(statsWrap);

  // Таблица.
  const tableWrap = el('div', { className: 'table-wrap' });
  body.appendChild(tableWrap);

  let dashboard: DashboardView | null = null;
  let pollTimer: ReturnType<typeof setInterval> | null = null;

  async function load(manual = false): Promise<void> {
    if (manual) refreshBtn.disabled = true;
    try {
      dashboard = await api.dashboard();
      renderStats(dashboard);
      renderTable(dashboard);
      updated.textContent = `Обновлено: ${new Date().toLocaleTimeString('ru-RU')}`;
    } catch (err) {
      if (manual) toastFromError(err);
      updated.textContent = 'Ошибка обновления';
    } finally {
      if (manual) refreshBtn.disabled = false;
    }
  }

  function renderStats(d: DashboardView): void {
    statsWrap.replaceChildren();
    const grid = el('div', { className: 'teacher__stats' });
    grid.appendChild(statCard('👨‍🎓', 'Студентов', d.studentCount));
    grid.appendChild(statCard('🧩', 'Решено задач', d.solvedCount));
    grid.appendChild(statCard('✅', 'Принято решений', d.acceptedCount));
    grid.appendChild(statCard('⚠️', 'Ошибок', d.errorCount, d.errorCount > 0 ? 'var(--danger)' : undefined));
    statsWrap.appendChild(grid);
  }

  function renderTable(d: DashboardView): void {
    tableWrap.replaceChildren();
    if (!d.problems.length && !d.rows.length) {
      tableWrap.appendChild(emptyState('Нет данных. Дождитесь, пока студенты начнут решать задачи.'));
      return;
    }

    const table = el('table', { className: 'data-table' });
    const thead = el('thead');
    const headRow = el('tr');
    headRow.appendChild(el('th', { text: 'Студент' }));
    for (const p of d.problems) {
      const th = el('th', { text: p.title, title: p.title });
      th.style.maxWidth = '150px';
      th.style.overflow = 'hidden';
      th.style.textOverflow = 'ellipsis';
      headRow.appendChild(th);
    }
    headRow.appendChild(el('th', { text: 'Итог' }));
    thead.appendChild(headRow);
    table.appendChild(thead);

    const tbody = el('tbody');
    for (const row of d.rows) {
      const tr = el('tr');
      const nameTd = el('td', { className: 'student-name', text: row.studentName });
      tr.appendChild(nameTd);

      const cellMap = new Map(row.cells.map((c) => [c.slug, c]));
      for (const p of d.problems) {
        const cell = cellMap.get(p.slug);
        const td = el('td');
        td.appendChild(renderCell(row, p, cell));
        tr.appendChild(td);
      }

      // Итоговая колонка.
      const solved = row.cells.filter((c) => c.status === 'Solved').length;
      const total = d.problems.length;
      const totalTd = el('td', { text: `${solved}/${total}` });
      totalTd.style.fontWeight = '700';
      tr.appendChild(totalTd);

      tbody.appendChild(tr);
    }
    table.appendChild(tbody);
    tableWrap.appendChild(table);
  }

  function renderCell(student: StudentRow, problem: ProblemCell, cell: Cell | undefined): HTMLElement {
    const status = cell?.status ?? 'NotStarted';
    const color = CELL_STATUS_COLOR[status];
    const label = CELL_STATUS_LABEL[status];
    const btn = el('button', {
      className: 'cell-status',
      text: cell ? String(cell.score ?? cell.attempts ?? '') : '—',
      title: `${student.studentName} — ${problem.title}: ${label}${cell && cell.attempts ? ` (попыток: ${cell.attempts})` : ''}${cell && cell.score != null ? ` (баллы: ${cell.score})` : ''}`,
    });
    btn.style.background = color;
    btn.style.color = '#fff';
    btn.setAttribute('aria-label', `${student.studentName}, ${problem.title}: ${label}`);
    btn.addEventListener('click', () => void openCell(student, problem, cell));
    return btn;
  }

  async function openCell(student: StudentRow, problem: ProblemCell, cell: Cell | undefined): Promise<void> {
    const content = el('div');

    const summary = el('div', { className: 'flex items-center gap-8 mb-2' });
    summary.appendChild(el('h3', { className: 'problem__title', text: `${student.studentName} · ${problem.title}` }));
    summary.appendChild(el('span', {
      className: 'badge badge--dot',
      text: CELL_STATUS_LABEL[cell?.status ?? 'NotStarted'],
      style: `color:${CELL_STATUS_COLOR[cell?.status ?? 'NotStarted']}`,
    }));
    content.appendChild(summary);

    const meta = el('div', { className: 'kv mb-2' });
    meta.appendChild(el('div', { className: 'kv__k', text: 'Попытки' }));
    meta.appendChild(el('div', { className: 'kv__v', text: String(cell?.attempts ?? 0) }));
    meta.appendChild(el('div', { className: 'kv__k', text: 'Баллы' }));
    meta.appendChild(el('div', { className: 'kv__v', text: cell?.score != null ? String(cell.score) : '—' }));
    content.appendChild(meta);

    // Идентификатор последней попытки — расширение контракта (см. отчёт).
    const submissionId = (cell as Cell & { lastSubmissionId?: number }).lastSubmissionId;
    if (submissionId) {
      content.appendChild(el('div', { className: 'state' }, [el('div', { className: 'spinner spinner--lg' }), el('div', { className: 'state__text', text: 'Загрузка попытки…' })]));
      openModal({ title: 'Попытка', content, size: 'lg' });
      try {
        const sub = await api.submission(submissionId);
        content.replaceChildren(renderSubmission(sub));
      } catch (err) {
        content.replaceChildren(el('div', { className: 'state' }, [
          el('div', { className: 'state__icon', text: '⚠️' }),
          el('div', { className: 'state__text', text: err instanceof Error ? err.message : 'Не удалось загрузить попытку.' }),
        ]));
      }
      return;
    }

    content.appendChild(el('div', { className: 'state' }, [
      el('div', { className: 'state__icon', text: '📄' }),
      el('div', { className: 'state__text', text: 'Подробности попытки недоступны: сервер не передал идентификатор попытки для этой ячейки.' }),
    ]));
    openModal({ title: 'Попытка', content, size: 'md' });
  }

  function renderSubmission(sub: SubmissionView): HTMLElement {
    const wrap = el('div');

    const head = el('div', { className: 'flex items-center gap-8 mb-2' });
    head.appendChild(el('span', {
      className: 'badge badge--dot',
      text: EXECUTION_STATUS_LABEL[sub.status] ?? sub.status,
      style: `color:${sub.status === 'Accepted' ? 'var(--success)' : 'var(--danger)'}`,
    }));
    if (sub.statusMessage) head.appendChild(el('span', { className: 'muted', text: sub.statusMessage }));
    head.appendChild(el('span', { className: 'muted', style: 'margin-left:auto;', text: formatDate(sub.createdAt) }));
    wrap.appendChild(head);

    // Код.
    wrap.appendChild(el('h4', { className: 'problem__label', text: 'Код решения' }));
    const pre = el('pre', { className: 'code-view', html: escapeHtml(sub.code) });
    wrap.appendChild(pre);

    // Отчёт.
    let report: { passedCount?: number; totalCount?: number; tests?: { name: string; isPublic: boolean; status: string }[]; score?: { total?: number; maxTotal?: number } } = {};
    try {
      report = JSON.parse(sub.reportJson || '{}');
    } catch {
      report = {};
    }
    if (report.passedCount != null || report.totalCount != null) {
      wrap.appendChild(el('h4', { className: 'problem__label', text: 'Результаты' }));
      wrap.appendChild(el('div', { className: 'muted mb-2', text: `Пройдено ${report.passedCount ?? 0} из ${report.totalCount ?? 0}${report.score ? ` · баллы ${report.score.total}/${report.score.maxTotal}` : ''}` }));
      if (report.tests && report.tests.length) {
        const list = el('div', { className: 'test-list' });
        for (const t of report.tests) {
          const item = el('div', { className: 'submission-item' });
          item.appendChild(el('span', { className: 'test-item__status', text: t.status === 'Accepted' ? '✅' : '❌' }));
          item.appendChild(el('span', { className: 'submission-item__info', text: t.isPublic ? t.name : 'Скрытый тест' }));
          item.appendChild(el('span', { className: 'badge', text: EXECUTION_STATUS_LABEL[t.status as keyof typeof EXECUTION_STATUS_LABEL] ?? t.status }));
          list.appendChild(item);
        }
        wrap.appendChild(list);
      }
    }

    // Трасса (сводка).
    if (sub.traceJson) {
      wrap.appendChild(el('h4', { className: 'problem__label', text: 'Статистика трассировки' }));
      try {
        const trace = JSON.parse(sub.traceJson);
        const stats = trace.stats ?? trace;
        if (stats && typeof stats === 'object') {
          wrap.appendChild(renderMiniStats(stats));
        }
      } catch {
        wrap.appendChild(el('div', { className: 'muted', text: 'Не удалось разобрать трассу.' }));
      }
    }

    // Ручная оценка.
    wrap.appendChild(el('h4', { className: 'problem__label', text: 'Ручная оценка' }));
    wrap.appendChild(buildReviewForm(sub));

    return wrap;
  }

  function buildReviewForm(sub: SubmissionView): HTMLElement {
    const form = el('div', { className: 'flex gap-8 items-center' });
    const readability = el('input', { className: 'input', type: 'number', min: '0', max: '20', placeholder: 'Читаемость', value: '' });
    readability.style.width = '120px';
    const algorithm = el('input', { className: 'input', type: 'number', min: '0', max: '40', placeholder: 'Алгоритм', value: '' });
    algorithm.style.width = '120px';
    const send = el('button', { className: 'btn btn--primary', text: 'Сохранить оценку' });
    send.addEventListener('click', async () => {
      const r = parseInt(readability.value, 10);
      const a = parseInt(algorithm.value, 10);
      if (Number.isNaN(r) || Number.isNaN(a)) {
        toast('Введите оба значения оценки.', 'warning');
        return;
      }
      try {
        await api.reviewSubmission(sub.id, r, a);
        toast('Оценка сохранена.', 'success');
      } catch (err) {
        toastFromError(err);
      }
    });
    form.append(readability, algorithm, send);
    return form;
  }

  function renderMiniStats(stats: Record<string, unknown>): HTMLElement {
    const grid = el('div', { className: 'stats-grid' });
    const labels: [string, string][] = [
      ['comparisons', 'Сравнения'],
      ['arrayReads', 'Чтения'],
      ['arrayWrites', 'Записи'],
      ['swaps', 'Перестановки'],
      ['iterations', 'Итерации'],
      ['methodCalls', 'Вызовы'],
      ['maxDepth', 'Глубина'],
    ];
    for (const [key, label] of labels) {
      const v = stats[key];
      if (v == null) continue;
      const c = el('div', { className: 'stat-card' });
      c.appendChild(el('div', { className: 'stat-card__value', text: formatNumber(Number(v)) }));
      c.appendChild(el('div', { className: 'stat-card__label', text: label }));
      grid.appendChild(c);
    }
    return grid;
  }

  function buildRatingSwitch(): HTMLElement {
    let enabled = true;
    const label = el('label', { className: 'switch' });
    const input = el('input', { type: 'checkbox' });
    input.checked = enabled;
    label.appendChild(input);
    label.appendChild(el('span', { className: 'switch__track' }));
    label.appendChild(el('span', { text: 'Рейтинг' }));
    input.addEventListener('change', async () => {
      enabled = input.checked;
      try {
        await api.setRating(enabled);
        toast(enabled ? 'Рейтинг включён.' : 'Рейтинг выключен.', 'success');
      } catch (err) {
        input.checked = !enabled;
        enabled = !enabled;
        toastFromError(err);
      }
    });
    return label;
  }

  function downloadCsv(): void {
    const a = el('a', { href: api.exportCsvUrl, download: 'algolab-export.csv' });
    document.body.appendChild(a);
    a.click();
    a.remove();
  }

  function statCard(icon: string, label: string, value: number, color?: string): HTMLElement {
    const c = el('div', { className: 'stat-hero' });
    c.appendChild(el('div', { className: 'stat-hero__icon', text: icon }));
    c.appendChild(el('div', { className: 'stat-hero__value', text: formatNumber(value), style: color ? `color:${color}` : '' }));
    c.appendChild(el('div', { className: 'stat-hero__label', text: label }));
    return c;
  }

  function emptyState(text: string): HTMLElement {
    return el('div', { className: 'state' }, [
      el('div', { className: 'state__icon', text: '🗂️' }),
      el('div', { className: 'state__text', text }),
    ]);
  }

  syncThemeButtons();

  // Первая загрузка + polling.
  await load(true);
  pollTimer = setInterval(() => void load(false), POLL_INTERVAL);

  // Очистка таймера при уходе со страницы.
  window.addEventListener('hashchange', () => {
    if (pollTimer) {
      clearInterval(pollTimer);
      pollTimer = null;
    }
  }, { once: true });
}
