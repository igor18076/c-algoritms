// Раздел «Активность»: последние попытки и сохранения студентов,
// а также статистика режима «Предскажи следующий шаг».
import type {
  ActivitySavedSolutionView,
  ActivitySubmissionView,
  PredictProblemRowView,
  PredictStudentRowView,
  TeacherActivityView,
  TeacherPredictView,
} from '../api/teacher';
import { teacherApi } from '../api/teacher';
import { EXECUTION_STATUS_LABEL } from '../api/types';
import { toastFromError } from '../core/toast';
import { el } from '../core/utils';
import type { TeacherContext, TeacherSection } from './teacher-ui';
import {
  countLabel,
  emptyState,
  errorState,
  formatUtcDateTime,
  loadingState,
  sectionHead,
  statusBadge,
} from './teacher-ui';

/** Доля 0..1 → «83%». */
function percent(ratio: number): string {
  if (!Number.isFinite(ratio)) return '—';
  return `${Math.round(Math.max(0, Math.min(1, ratio)) * 100)}%`;
}

export function createActivitySection(ctx: TeacherContext): TeacherSection {
  let mounted = false;
  let host: HTMLElement | null = null;
  let listHost: HTMLElement;
  let metaLabel: HTMLElement;

  async function load(): Promise<void> {
    if (!mounted) return;
    listHost.replaceChildren(loadingState('Загрузка активности…'));
    const [activityResult, predictResult] = await Promise.allSettled([
      teacherApi.activity(50),
      teacherApi.predict(),
    ]);
    if (!mounted) return;
    if (activityResult.status === 'rejected') {
      const message = activityResult.reason instanceof Error ? activityResult.reason.message : 'Ошибка загрузки активности.';
      listHost.replaceChildren(errorState(message, () => void load()));
      toastFromError(activityResult.reason);
      return;
    }
    const activity: TeacherActivityView = activityResult.value;
    const predict = predictResult.status === 'fulfilled' ? predictResult.value : null;
    const predictError = predictResult.status === 'rejected'
      ? (predictResult.reason instanceof Error ? predictResult.reason.message : 'Ошибка загрузки статистики предсказаний.')
      : null;
    metaLabel.textContent = `${countLabel(activity.submissions.length, 'попытка', 'попытки', 'попыток')} · ${countLabel(activity.saves.length, 'сохранение', 'сохранения', 'сохранений')}`;
    render(activity, predict, predictError);
  }

  function render(activity: TeacherActivityView, predict: TeacherPredictView | null, predictError: string | null): void {
    listHost.replaceChildren();
    const grid = el('div', { className: 'teacher-activity' });

    // ---------- Предсказания следующего шага ----------
    grid.appendChild(renderPredictPanel(predict, predictError));

    // ---------- Попытки ----------
    const attemptsPanel = el('div', { className: 'teacher-panel teacher-activity__panel' });
    const attemptsHead = el('div', { className: 'teacher-panel__head' });
    attemptsHead.appendChild(el('span', { className: 'teacher-panel__title', text: 'Последние попытки' }));
    attemptsHead.appendChild(el('span', { className: 'badge', text: String(activity.submissions.length) }));
    attemptsPanel.appendChild(attemptsHead);
    const attemptsBody = el('div', { className: 'teacher-activity__list' });
    if (!activity.submissions.length) {
      attemptsBody.appendChild(emptyState('📉', 'Попыток пока нет', 'Здесь появятся последние запуски и проверки студентов.'));
    } else {
      for (const sub of activity.submissions) attemptsBody.appendChild(renderAttemptRow(sub));
    }
    attemptsPanel.appendChild(attemptsBody);
    grid.appendChild(attemptsPanel);

    // ---------- Сохранения ----------
    const savesPanel = el('div', { className: 'teacher-panel teacher-activity__panel' });
    const savesHead = el('div', { className: 'teacher-panel__head' });
    savesHead.appendChild(el('span', { className: 'teacher-panel__title', text: 'Последние сохранения' }));
    savesHead.appendChild(el('span', { className: 'badge', text: String(activity.saves.length) }));
    savesPanel.appendChild(savesHead);
    const savesBody = el('div', { className: 'teacher-activity__list' });
    if (!activity.saves.length) {
      savesBody.appendChild(emptyState('💾', 'Сохранений пока нет', 'Код, который студенты сохраняют, появится здесь.'));
    } else {
      for (const save of activity.saves) savesBody.appendChild(renderSaveRow(save));
    }
    savesPanel.appendChild(savesBody);
    grid.appendChild(savesPanel);

    listHost.appendChild(grid);
  }

  function renderPredictPanel(predict: TeacherPredictView | null, error: string | null): HTMLElement {
    const panel = el('div', { className: 'teacher-panel teacher-predict', 'data-testid': 'predict-panel' });
    const head = el('div', { className: 'teacher-panel__head' });
    head.appendChild(el('span', { className: 'teacher-panel__title', text: 'Предсказания следующего шага' }));
    if (predict) {
      head.appendChild(el('span', { className: 'badge', text: `${predict.totals.total} отв.` }));
      head.appendChild(el('span', {
        className: 'teacher-predict__overall',
        text: `Точность: ${percent(predict.totals.accuracy)}`,
      }));
    }
    panel.appendChild(head);

    const body = el('div', { className: 'teacher-predict__body' });
    if (error) {
      body.appendChild(errorState(error, () => void load()));
      panel.appendChild(body);
      return panel;
    }
    if (!predict || predict.totals.total === 0) {
      body.appendChild(emptyState(
        '🧠',
        'Предсказаний пока нет',
        'Когда студенты включат режим «Предскажи следующий шаг» и ответят на вопросы, здесь появится точность по студентам и задачам.',
      ));
      panel.appendChild(body);
      return panel;
    }

    const summary = el('div', { className: 'teacher-predict__summary' });
    summary.appendChild(predictSummaryCard('Всего ответов', String(predict.totals.total)));
    summary.appendChild(predictSummaryCard('Верно', String(predict.totals.correct)));
    summary.appendChild(predictSummaryCard('Точность', percent(predict.totals.accuracy)));
    summary.appendChild(predictSummaryCard('Студентов', String(predict.totals.studentCount)));
    summary.appendChild(predictSummaryCard('Задач', String(predict.totals.problemCount)));
    body.appendChild(summary);

    const tables = el('div', { className: 'teacher-predict__tables' });
    tables.appendChild(renderPredictStudentTable(predict.byStudent));
    tables.appendChild(renderPredictProblemTable(predict.byProblem));
    body.appendChild(tables);

    if (predict.rows.length) {
      body.appendChild(renderPredictPairsTable(predict));
    }

    panel.appendChild(body);
    return panel;
  }

  function predictSummaryCard(label: string, value: string): HTMLElement {
    const card = el('div', { className: 'teacher-predict__stat' });
    card.appendChild(el('div', { className: 'teacher-predict__stat-value', text: value }));
    card.appendChild(el('div', { className: 'teacher-predict__stat-label', text: label }));
    return card;
  }

  function renderPredictStudentTable(rows: PredictStudentRowView[]): HTMLElement {
    const block = el('div', { className: 'teacher-predict__table' });
    block.appendChild(el('div', { className: 'teacher-predict__table-title', text: 'Точность по студентам' }));
    const wrap = el('div', { className: 'teacher-table-wrap' });
    const table = el('table', { className: 'teacher-table teacher-predict-table' });
    const thead = el('thead');
    const headRow = el('tr');
    for (const title of ['Студент', 'Верно', 'Всего', 'Точность']) headRow.appendChild(el('th', { text: title }));
    thead.appendChild(headRow);
    table.appendChild(thead);
    const tbody = el('tbody');
    for (const row of rows) {
      const tr = el('tr', { 'data-testid': 'predict-by-student' });
      tr.appendChild(el('td', { className: 'teacher-predict-table__name', text: row.studentName }));
      tr.appendChild(el('td', { className: 'teacher-cell--center', text: String(row.correct) }));
      tr.appendChild(el('td', { className: 'teacher-cell--center', text: String(row.total) }));
      const accCell = el('td');
      accCell.appendChild(accuracyBadge(row.accuracy));
      tr.appendChild(accCell);
      tbody.appendChild(tr);
    }
    table.appendChild(tbody);
    wrap.appendChild(table);
    block.appendChild(wrap);
    return block;
  }

  function renderPredictProblemTable(rows: PredictProblemRowView[]): HTMLElement {
    const block = el('div', { className: 'teacher-predict__table' });
    block.appendChild(el('div', { className: 'teacher-predict__table-title', text: 'Точность по задачам' }));
    const wrap = el('div', { className: 'teacher-table-wrap' });
    const table = el('table', { className: 'teacher-table teacher-predict-table' });
    const thead = el('thead');
    const headRow = el('tr');
    for (const title of ['Задача', 'Верно', 'Всего', 'Точность']) headRow.appendChild(el('th', { text: title }));
    thead.appendChild(headRow);
    table.appendChild(thead);
    const tbody = el('tbody');
    for (const row of rows) {
      const tr = el('tr', { 'data-testid': 'predict-by-problem' });
      const titleCell = el('td', { className: 'teacher-predict-table__name' });
      titleCell.appendChild(el('div', { text: row.problemTitle }));
      titleCell.appendChild(el('div', { className: 'teacher-predict-table__slug mono', text: row.problemSlug }));
      tr.appendChild(titleCell);
      tr.appendChild(el('td', { className: 'teacher-cell--center', text: String(row.correct) }));
      tr.appendChild(el('td', { className: 'teacher-cell--center', text: String(row.total) }));
      const accCell = el('td');
      accCell.appendChild(accuracyBadge(row.accuracy));
      tr.appendChild(accCell);
      tbody.appendChild(tr);
    }
    table.appendChild(tbody);
    wrap.appendChild(table);
    block.appendChild(wrap);
    return block;
  }

  function renderPredictPairsTable(predict: TeacherPredictView): HTMLElement {
    const block = el('div', { className: 'teacher-predict__table teacher-predict__table--pairs' });
    block.appendChild(el('div', { className: 'teacher-predict__table-title', text: 'По парам «студент — задача»' }));
    const wrap = el('div', { className: 'teacher-table-wrap' });
    const table = el('table', { className: 'teacher-table teacher-predict-table' });
    const thead = el('thead');
    const headRow = el('tr');
    for (const title of ['Студент', 'Задача', 'Верно', 'Всего', 'Точность']) headRow.appendChild(el('th', { text: title }));
    thead.appendChild(headRow);
    table.appendChild(thead);
    const tbody = el('tbody');
    for (const row of predict.rows) {
      const tr = el('tr', { 'data-testid': 'predict-by-pair' });
      tr.appendChild(el('td', { className: 'teacher-predict-table__name', text: row.studentName }));
      const taskCell = el('td');
      taskCell.appendChild(el('div', { text: row.problemTitle }));
      taskCell.appendChild(el('div', { className: 'teacher-predict-table__slug mono', text: row.problemSlug }));
      tr.appendChild(taskCell);
      tr.appendChild(el('td', { className: 'teacher-cell--center', text: String(row.correct) }));
      tr.appendChild(el('td', { className: 'teacher-cell--center', text: String(row.total) }));
      const accCell = el('td');
      accCell.appendChild(accuracyBadge(row.accuracy));
      tr.appendChild(accCell);
      tbody.appendChild(tr);
    }
    table.appendChild(tbody);
    wrap.appendChild(table);
    block.appendChild(wrap);
    return block;
  }

  function accuracyBadge(accuracy: number): HTMLElement {
    const badge = el('span', { className: 'badge teacher-predict__acc', text: percent(accuracy) });
    badge.style.color = accuracy >= 0.7 ? 'var(--success)' : accuracy >= 0.4 ? 'var(--warning)' : 'var(--danger)';
    badge.title = 'Доля верных предсказаний';
    return badge;
  }

  function renderAttemptRow(sub: ActivitySubmissionView): HTMLElement {
    const row = el('button', {
      className: 'teacher-activity-row',
      type: 'button',
      'data-testid': 'activity-attempt',
      'data-submission-id': String(sub.id),
      title: 'Открыть попытку',
    });
    row.appendChild(el('span', { className: 'teacher-activity-row__time', text: formatUtcDateTime(sub.createdAt) }));

    const main = el('span', { className: 'teacher-activity-row__main' });
    const line = el('span', { className: 'teacher-activity-row__line' });
    line.appendChild(el('span', { className: 'teacher-activity-row__student', text: sub.studentName }));
    line.appendChild(el('span', { className: 'teacher-dot', text: '·' }));
    line.appendChild(el('span', { className: 'teacher-activity-row__task', text: sub.problemTitle }));
    main.appendChild(line);
    const subLine = el('span', { className: 'teacher-activity-row__sub' });
    subLine.appendChild(el('span', { className: 'mono', text: sub.problemSlug }));
    subLine.appendChild(el('span', { className: 'teacher-dot', text: '·' }));
    subLine.appendChild(el('span', { text: `Пройдено ${sub.passedCount} из ${sub.totalCount}` }));
    main.appendChild(subLine);
    row.appendChild(main);

    const flags = el('span', { className: 'teacher-activity-row__flags' });
    if (sub.needsReview) {
      const flag = el('span', { className: 'badge', text: 'На проверку' });
      flag.style.color = 'var(--warning)';
      flags.appendChild(flag);
    }
    if (sub.needsOralDefense) {
      const flag = el('span', { className: 'badge', text: 'Устная защита' });
      flag.style.color = 'var(--primary-2)';
      flags.appendChild(flag);
    }
    row.appendChild(flags);
    row.appendChild(statusBadge(sub.status, EXECUTION_STATUS_LABEL[sub.status] ?? sub.status));
    row.addEventListener('click', () => ctx.openAttempt(sub.id, () => void load()));
    return row;
  }

  function renderSaveRow(save: ActivitySavedSolutionView): HTMLElement {
    const row = el('button', {
      className: 'teacher-activity-row',
      type: 'button',
      'data-testid': 'activity-save',
      title: 'Открыть сохранённый код',
    });
    row.appendChild(el('span', { className: 'teacher-activity-row__time', text: formatUtcDateTime(save.updatedAt) }));
    const main = el('span', { className: 'teacher-activity-row__main' });
    const line = el('span', { className: 'teacher-activity-row__line' });
    line.appendChild(el('span', { className: 'teacher-activity-row__student', text: save.studentName }));
    line.appendChild(el('span', { className: 'teacher-dot', text: '·' }));
    line.appendChild(el('span', { className: 'teacher-activity-row__task', text: save.problemTitle }));
    main.appendChild(line);
    main.appendChild(el('span', { className: 'teacher-activity-row__sub mono', text: save.problemSlug }));
    row.appendChild(main);
    row.appendChild(el('span', { className: 'teacher-activity-row__open', text: 'Код →' }));
    row.addEventListener('click', () => ctx.openSavedCode(save.studentId, save.problemSlug));
    return row;
  }

  return {
    mount(target: HTMLElement): void {
      host = target;
      mounted = true;
      const section = el('div', { className: 'teacher-section' });
      const refreshBtn = el('button', { className: 'btn btn--ghost', text: '↻ Обновить', 'data-testid': 'activity-refresh' });
      refreshBtn.addEventListener('click', () => void load());
      section.appendChild(
        sectionHead({
          title: 'Активность',
          subtitle: 'Последние попытки и сохранения студентов — откройте решение или сохранённый код.',
          icon: '⚡',
          actions: [refreshBtn],
        }),
      );
      metaLabel = el('div', { className: 'teacher-list-meta' });
      section.appendChild(metaLabel);
      listHost = el('div');
      listHost.appendChild(loadingState('Загрузка активности…'));
      section.appendChild(listHost);
      host.replaceChildren(section);
      void load();
    },
    unmount(): void {
      mounted = false;
      host = null;
    },
  };
}
