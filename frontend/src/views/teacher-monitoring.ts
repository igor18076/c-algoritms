// Раздел «Мониторинг»: метрики, матрица «студенты × задачи», CSV, рейтинг.
import { api } from '../api/api';
import {
  CELL_STATUS_COLOR,
  CELL_STATUS_LABEL,
  type Cell,
  type DashboardView,
  type ProblemCell,
  type StudentRow,
} from '../api/types';
import { toast, toastFromError } from '../core/toast';
import { el, formatNumber } from '../core/utils';
import type { TeacherContext, TeacherSection } from './teacher-ui';
import { emptyState, errorState, loadingState, sectionHead } from './teacher-ui';

const POLL_INTERVAL = 4000;

type DashboardWithRating = DashboardView & { ratingEnabled?: boolean };
type CellWithSubmission = Cell & { lastSubmissionId?: number };

export function createMonitoringSection(ctx: TeacherContext): TeacherSection {
  let host: HTMLElement | null = null;
  let mounted = false;
  let dashboard: DashboardWithRating | null = null;
  let pollTimer: ReturnType<typeof setInterval> | null = null;
  let archivedSlugs = new Set<string>();
  let problemsLoaded = false;

  let statsWrap: HTMLElement;
  let tableWrap: HTMLElement;
  let refreshBtn: HTMLButtonElement;
  let updatedLabel: HTMLElement;
  let ratingInput: HTMLInputElement | null = null;
  let ratingInitialized = false;

  async function load(manual = false): Promise<void> {
    if (!mounted) return;
    if (manual) {
      refreshBtn.disabled = true;
      refreshBtn.textContent = '↻ Обновление…';
    }
    try {
      const data = (await api.dashboard()) as DashboardWithRating;
      if (!mounted) return;
      if (!problemsLoaded) {
        // Архивированные задания скрыты от студентов — не показываем их и в матрице.
        try {
          const all = await ctx.loadProblems();
          archivedSlugs = new Set(all.filter((p) => p.archived).map((p) => p.slug));
        } catch {
          /* матрица останется без фильтра */
        }
        problemsLoaded = true;
        if (!mounted) return;
      }
      dashboard = data;
      renderStats(data);
      renderTable(data);
      updatedLabel.textContent = `Обновлено: ${new Date().toLocaleTimeString('ru-RU')}`;
      updatedLabel.classList.remove('teacher-updated--error');
      if (ratingInput && !ratingInitialized && typeof data.ratingEnabled === 'boolean') {
        ratingInput.checked = data.ratingEnabled;
        ratingInitialized = true;
      }
    } catch (err) {
      if (!mounted) return;
      if (manual) toastFromError(err);
      updatedLabel.textContent = 'Не удалось обновить данные';
      updatedLabel.classList.add('teacher-updated--error');
      if (!dashboard) {
        tableWrap.replaceChildren(
          errorState(err instanceof Error ? err.message : 'Ошибка загрузки.', () => void load(true)),
        );
      }
    } finally {
      if (manual) {
        refreshBtn.disabled = false;
        refreshBtn.textContent = '↻ Обновить';
      }
    }
  }

  function renderStats(d: DashboardWithRating): void {
    statsWrap.replaceChildren();
    const grid = el('div', { className: 'teacher__stats' });
    grid.appendChild(statCard('👨‍🎓', 'Студентов', d.studentCount));
    grid.appendChild(statCard('🧩', 'Решено задач', d.solvedCount));
    grid.appendChild(statCard('✅', 'Принято решений', d.acceptedCount));
    grid.appendChild(statCard('⚠️', 'Ошибок', d.errorCount, d.errorCount > 0 ? 'var(--danger)' : undefined));
    statsWrap.appendChild(grid);
  }

  function statCard(icon: string, label: string, value: number, color?: string): HTMLElement {
    const c = el('div', { className: 'stat-hero' });
    c.appendChild(el('div', { className: 'stat-hero__icon', text: icon }));
    c.appendChild(el('div', { className: 'stat-hero__value', text: formatNumber(value), style: color ? `color:${color}` : '' }));
    c.appendChild(el('div', { className: 'stat-hero__label', text: label }));
    return c;
  }

  function visibleProblems(d: DashboardWithRating): ProblemCell[] {
    if (!archivedSlugs.size) return d.problems;
    return d.problems.filter((p) => !archivedSlugs.has(p.slug));
  }

  function renderTable(d: DashboardWithRating): void {
    tableWrap.replaceChildren();
    const problems = visibleProblems(d);
    if (!problems.length && !d.rows.length) {
      tableWrap.appendChild(
        emptyState('🗂️', 'Нет данных для мониторинга', 'Дождитесь, пока студенты начнут решать задачи.'),
      );
      return;
    }

    const scroll = el('div', { className: 'teacher-table-wrap' });
    const table = el('table', { className: 'data-table teacher-monitor-table' });

    const thead = el('thead');
    const headRow = el('tr');
    const studentTh = el('th', { className: 'teacher-sticky-col', text: 'Студент' });
    headRow.appendChild(studentTh);
    for (const p of problems) {
      const th = el('th', {
        className: 'teacher-col-head',
        title: `${p.title} · ${p.slug}`,
        'data-problem-head': p.slug,
      });
      th.appendChild(el('span', { className: 'teacher-col-head__text', text: p.title }));
      th.appendChild(el('span', { className: 'teacher-col-head__slug', text: p.slug }));
      headRow.appendChild(th);
    }
    headRow.appendChild(el('th', { className: 'teacher-total-col', text: 'Итог' }));
    thead.appendChild(headRow);
    table.appendChild(thead);

    const tbody = el('tbody');
    for (const row of d.rows) {
      const tr = el('tr');
      const nameTd = el('td', { className: 'student-name teacher-sticky-col', text: row.studentName });
      nameTd.title = row.studentName;
      tr.appendChild(nameTd);

      const cellMap = new Map(row.cells.map((c) => [c.slug, c]));
      for (const p of problems) {
        const cell = cellMap.get(p.slug);
        const td = el('td', { className: 'teacher-cell' });
        td.appendChild(renderCell(row, p, cell));
        tr.appendChild(td);
      }

      const solved = row.cells.filter((c) => c.status === 'Solved').length;
      const totalTd = el('td', { className: 'teacher-total-col', text: `${solved}/${problems.length}` });
      tr.appendChild(totalTd);
      tbody.appendChild(tr);
    }
    table.appendChild(tbody);
    scroll.appendChild(table);
    tableWrap.appendChild(scroll);
    tableWrap.appendChild(buildLegend());
  }

  function buildLegend(): HTMLElement {
    const legend = el('div', { className: 'teacher-legend' });
    legend.appendChild(el('span', { className: 'teacher-legend__title', text: 'Легенда:' }));
    for (const status of ['NotStarted', 'InProgress', 'HasErrors', 'Solved'] as const) {
      const item = el('span', { className: 'teacher-legend__item' });
      const dot = el('span', { className: 'teacher-legend__dot' });
      dot.style.background = CELL_STATUS_COLOR[status];
      item.appendChild(dot);
      item.appendChild(el('span', { text: CELL_STATUS_LABEL[status] }));
      legend.appendChild(item);
    }
    legend.appendChild(el('span', { className: 'teacher-legend__hint', text: 'Число в ячейке — баллы или число попыток' }));
    return legend;
  }

  function renderCell(student: StudentRow, problem: ProblemCell, cell: CellWithSubmission | undefined): HTMLElement {
    const status = cell?.status ?? 'NotStarted';
    const label = CELL_STATUS_LABEL[status];
    const text = cell ? String(cell.score ?? (cell.attempts > 0 ? cell.attempts : '—')) : '—';
    const btn = el('button', {
      className: `cell-status${status === 'NotStarted' ? ' cell-status--empty' : ''}`,
      text,
      title: `${student.studentName} — ${problem.title}: ${label}${cell && cell.attempts ? `, попыток: ${cell.attempts}` : ''}${cell && cell.score != null ? `, баллы: ${cell.score}` : ''}`,
      'data-testid': 'monitor-cell',
      'data-student': student.studentName,
      'data-problem': problem.slug,
    });
    btn.style.background = CELL_STATUS_COLOR[status];
    btn.setAttribute('aria-label', `${student.studentName}, ${problem.title}: ${label}`);
    btn.addEventListener('click', () => {
      const submissionId = cell?.lastSubmissionId;
      if (submissionId) {
        ctx.openAttempt(submissionId);
      } else {
        toast('У этой ячейки пока нет попыток для просмотра.', 'info');
      }
    });
    return btn;
  }

  function buildToolbar(): HTMLElement {
    const toolbar = el('div', { className: 'teacher-toolbar' });
    refreshBtn = el('button', { className: 'btn btn--primary', text: '↻ Обновить', 'data-testid': 'monitor-refresh' });
    refreshBtn.addEventListener('click', () => void load(true));

    const exportBtn = el('button', { className: 'btn btn--ghost', text: '⬇ Выгрузить CSV', 'data-testid': 'monitor-export' });
    exportBtn.addEventListener('click', () => downloadCsv());

    toolbar.appendChild(refreshBtn);
    toolbar.appendChild(exportBtn);

    const legend = el('span', { className: 'teacher-toolbar__sep' });
    toolbar.appendChild(legend);
    toolbar.appendChild(el('span', { className: 'spacer' }));

    const rating = buildRatingSwitch();
    toolbar.appendChild(rating);

    updatedLabel = el('span', { className: 'teacher-updated' });
    toolbar.appendChild(updatedLabel);
    return toolbar;
  }

  function buildRatingSwitch(): HTMLElement {
    const label = el('label', { className: 'switch' });
    ratingInput = el('input', { type: 'checkbox' });
    ratingInput.checked = true;
    label.appendChild(ratingInput);
    label.appendChild(el('span', { className: 'switch__track' }));
    label.appendChild(el('span', { text: 'Рейтинг' }));
    ratingInput.addEventListener('change', async () => {
      const input = ratingInput;
      if (!input) return;
      const enabled = input.checked;
      try {
        await api.setRating(enabled);
        toast(enabled ? 'Рейтинг включён.' : 'Рейтинг выключен.', 'success');
      } catch (err) {
        input.checked = !enabled;
        toastFromError(err);
      }
    });
    return label;
  }

  function downloadCsv(): void {
    const a = el('a', { href: api.exportCsvUrl, download: 'algolab-export.csv' });
    document.body.appendChild(a);
    a.click();
    setTimeout(() => a.remove(), 0);
    toast('Выгрузка CSV сформирована.', 'success');
  }

  return {
    async mount(target: HTMLElement): Promise<void> {
      host = target;
      mounted = true;
      problemsLoaded = false;
      const section = el('div', { className: 'teacher-section' });
      section.appendChild(
        sectionHead({
          title: 'Мониторинг',
          subtitle: 'Матрица «студенты × задачи»: клик по ячейке открывает решение и статистику.',
          icon: '📊',
        }),
      );
      section.appendChild(buildToolbar());

      statsWrap = el('div');
      section.appendChild(statsWrap);

      tableWrap = el('div', { className: 'teacher-panel teacher-panel--table' });
      tableWrap.appendChild(loadingState('Загрузка статистики…'));
      section.appendChild(tableWrap);

      host.replaceChildren(section);
      await load(true);

      pollTimer = setInterval(() => void load(false), POLL_INTERVAL);
    },
    unmount(): void {
      mounted = false;
      if (pollTimer) {
        clearInterval(pollTimer);
        pollTimer = null;
      }
      host = null;
    },
  };
}
