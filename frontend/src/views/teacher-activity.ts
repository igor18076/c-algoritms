// Раздел «Активность»: последние попытки и сохранения студентов.
import type { ActivitySavedSolutionView, ActivitySubmissionView, TeacherActivityView } from '../api/teacher';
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

export function createActivitySection(ctx: TeacherContext): TeacherSection {
  let mounted = false;
  let host: HTMLElement | null = null;
  let listHost: HTMLElement;
  let metaLabel: HTMLElement;

  async function load(): Promise<void> {
    if (!mounted) return;
    listHost.replaceChildren(loadingState('Загрузка активности…'));
    try {
      const activity: TeacherActivityView = await teacherApi.activity(50);
      if (!mounted) return;
      metaLabel.textContent = `${countLabel(activity.submissions.length, 'попытка', 'попытки', 'попыток')} · ${countLabel(activity.saves.length, 'сохранение', 'сохранения', 'сохранений')}`;
      render(activity);
    } catch (err) {
      if (!mounted) return;
      listHost.replaceChildren(
        errorState(err instanceof Error ? err.message : 'Ошибка загрузки активности.', () => void load()),
      );
      toastFromError(err);
    }
  }

  function render(activity: TeacherActivityView): void {
    listHost.replaceChildren();
    const grid = el('div', { className: 'teacher-activity' });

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
