// Раздел «Занятия»: список, создание/редактирование с выбором задач
// (обязательные/дополнительные), досрочное завершение.
import type { GroupView, ProblemEditorView, SessionSummaryView, SessionUpsertPayload, SessionView } from '../api/teacher';
import { teacherApi } from '../api/teacher';
import { confirmModal, openModal } from '../core/modal';
import { toast, toastFromError } from '../core/toast';
import { el } from '../core/utils';
import type { TeacherContext, TeacherSection } from './teacher-ui';
import {
  badge,
  checkboxEl,
  countLabel,
  defaultSessionEnd,
  defaultSessionStart,
  emptyState,
  errorState,
  fieldWrap,
  formatUtcDateTime,
  fromLocalInputValue,
  inputEl,
  levelBadge,
  loadingState,
  sectionHead,
  selectEl,
  sessionState,
  setBusy,
  toLocalInputValue,
} from './teacher-ui';

interface PickerRow {
  problem: ProblemEditorView;
  node: HTMLElement;
  include: HTMLInputElement;
  mandatory: HTMLInputElement;
}

export function createSessionsSection(ctx: TeacherContext): TeacherSection {
  let mounted = false;
  let host: HTMLElement | null = null;
  let sessions: SessionSummaryView[] = [];
  let listHost: HTMLElement;
  let metaLabel: HTMLElement;
  let highlightId: number | null = null;

  async function load(force = false): Promise<void> {
    if (!mounted) return;
    if (!sessions.length) listHost.replaceChildren(loadingState('Загрузка занятий…'));
    try {
      sessions = await teacherApi.sessions();
      if (!mounted) return;
      metaLabel.textContent = countLabel(sessions.length, 'занятие', 'занятия', 'занятий');
      render();
    } catch (err) {
      if (!mounted) return;
      listHost.replaceChildren(
        errorState(err instanceof Error ? err.message : 'Ошибка загрузки занятий.', () => void load(true)),
      );
    }
  }

  function render(): void {
    listHost.replaceChildren();
    if (!sessions.length) {
      listHost.appendChild(
        emptyState('🗓️', 'Занятий пока нет', 'Создайте занятие, выберите группу и задачи.' ),
      );
      return;
    }

    const grid = el('div', { className: 'teacher-sessions' });
    for (const session of sessions) {
      grid.appendChild(renderCard(session));
    }
    listHost.appendChild(grid);
  }

  function renderCard(session: SessionSummaryView): HTMLElement {
    const state = sessionState(session);
    const card = el('div', {
      className: `teacher-session-card${state.kind === 'active' ? ' teacher-session-card--active' : ''}${state.kind === 'ended' ? ' teacher-session-card--ended' : ''}`,
      'data-testid': 'session-card',
      'data-session-id': String(session.id),
    });
    if (highlightId === session.id) {
      card.classList.add('teacher-row--highlight');
      requestAnimationFrame(() => card.scrollIntoView({ block: 'nearest' }));
      highlightId = null;
    }

    const head = el('div', { className: 'teacher-session-card__head' });
    const titleBox = el('div', { className: 'teacher-session-card__title-box' });
    titleBox.appendChild(el('h3', { className: 'teacher-session-card__title', text: session.title }));
    titleBox.appendChild(el('div', { className: 'teacher-session-card__group', text: session.groupName }));
    head.appendChild(titleBox);
    const stateBadge = badge(state.label, { color: state.color });
    head.appendChild(stateBadge);
    card.appendChild(head);

    const times = el('div', { className: 'teacher-session-card__times' });
    times.appendChild(el('div', { className: 'teacher-session-card__time', text: `Начало: ${formatUtcDateTime(session.startTime)}` }));
    times.appendChild(el('div', { className: 'teacher-session-card__time', text: `Окончание: ${formatUtcDateTime(session.endTime)}` }));
    card.appendChild(times);

    const counts = el('div', { className: 'teacher-session-card__counts' });
    counts.appendChild(el('span', { className: 'badge', text: `Всего задач: ${session.problemCount}` }));
    counts.appendChild(el('span', { className: 'badge', text: `Обязательных: ${session.mandatoryCount}` }));
    counts.appendChild(el('span', { className: 'badge', text: `Дополнительных: ${session.optionalCount}` }));
    if (session.showRating) counts.appendChild(el('span', { className: 'badge', text: 'Рейтинг включён' }));
    card.appendChild(counts);

    const actions = el('div', { className: 'teacher-session-card__actions' });
    const editBtn = el('button', {
      className: 'btn btn--ghost btn--sm',
      text: '✏️ Редактировать',
      title: 'Изменить занятие',
      'data-testid': 'session-edit',
    });
    editBtn.addEventListener('click', () => void openSessionModal(session));
    actions.appendChild(editBtn);

    const endBtn = el('button', {
      className: 'btn btn--ghost btn--sm',
      text: '⏹ Завершить',
      title: 'Досрочно завершить занятие',
      'data-testid': 'session-end',
    });
    if (state.kind === 'ended') {
      endBtn.disabled = true;
      endBtn.title = 'Занятие уже завершено';
    } else {
      endBtn.addEventListener('click', () => void endSession(session, endBtn));
    }
    actions.appendChild(endBtn);
    card.appendChild(actions);
    return card;
  }

  async function endSession(session: SessionSummaryView, button: HTMLButtonElement): Promise<void> {
    const ok = await confirmModal(
      'Завершить занятие досрочно?',
      `Занятие «${session.title}» будет завершено сейчас. Студенты больше не увидят его как активное.`,
      'Завершить',
      'danger',
    );
    if (!ok) return;
    setBusy(button, true, 'Завершаем…');
    try {
      await teacherApi.endSession(session.id);
      toast('Занятие завершено.', 'success');
      highlightId = session.id;
      await load(true);
    } catch (err) {
      toastFromError(err);
      setBusy(button, false);
    }
  }

  async function openSessionModal(summary: SessionSummaryView | null): Promise<void> {
    const isNew = summary === null;
    let groups: GroupView[] = [];
    let problems: ProblemEditorView[] = [];
    try {
      [groups, problems] = await Promise.all([ctx.loadGroups(), ctx.loadProblems()]);
    } catch (err) {
      toastFromError(err);
      return;
    }
    if (!groups.length) {
      toast('Сначала создайте учебную группу в разделе «Группы».', 'warning', 6000);
      return;
    }

    let detail: SessionView | null = null;
    if (summary) {
      try {
        detail = await teacherApi.session(summary.id);
      } catch (err) {
        toastFromError(err);
        return;
      }
    }

    const content = el('div', { className: 'teacher-form' });
    const errorBox = el('div', { className: 'teacher-form-error', role: 'alert' });
    errorBox.hidden = true;
    content.appendChild(errorBox);

    const mainGrid = el('div', { className: 'teacher-form-grid' });
    const groupSelect = selectEl(
      groups.map((g) => ({
        value: String(g.id),
        label: `${g.name} · код ${g.joinCode} · студентов: ${g.studentCount}`,
      })),
      String(detail?.groupId ?? groups[0].id),
    );
    groupSelect.id = 'session-group';
    const titleInput = inputEl({ value: detail?.title ?? 'Практическое занятие', placeholder: 'Название занятия' });
    titleInput.id = 'session-title';
    const startInput = inputEl({
      type: 'datetime-local',
      value: detail ? toLocalInputValue(detail.startTime) : defaultSessionStart(),
    });
    startInput.id = 'session-start';
    const endInput = inputEl({
      type: 'datetime-local',
      value: detail ? toLocalInputValue(detail.endTime) : defaultSessionEnd(),
    });
    endInput.id = 'session-end';
    const rating = checkboxEl('Показывать рейтинг на занятии', detail?.showRating ?? true);
    mainGrid.append(
      fieldWrap('Учебная группа', groupSelect),
      fieldWrap('Название занятия', titleInput),
      fieldWrap('Начало', startInput, 'Дата и время в вашем часовом поясе'),
      fieldWrap('Окончание', endInput),
      fieldWrap('Рейтинг', rating.wrap),
    );
    const mainSection = el('section', { className: 'teacher-form__section' });
    mainSection.appendChild(el('div', { className: 'teacher-form__legend', text: 'Основное' }));
    mainSection.appendChild(mainGrid);
    content.appendChild(mainSection);

    // ---------- Выбор задач ----------
    const pickerSection = el('section', { className: 'teacher-form__section' });
    const pickerHead = el('div', { className: 'teacher-form__legend' });
    pickerHead.appendChild(el('span', { text: 'Задачи занятия' }));
    const counter = el('span', { className: 'teacher-picker__counter' });
    pickerHead.appendChild(counter);
    pickerSection.appendChild(pickerHead);

    const picker = el('div', { className: 'teacher-picker' });
    const pickerTop = el('div', { className: 'teacher-picker__head' });
    const search = inputEl({ placeholder: 'Поиск задачи…', className: 'input' });
    search.id = 'session-problem-search';
    const selectAll = el('button', { className: 'btn btn--ghost btn--sm', text: 'Выбрать все', type: 'button' });
    const clearAll = el('button', { className: 'btn btn--ghost btn--sm', text: 'Снять все', type: 'button' });
    pickerTop.append(search, selectAll, clearAll);
    picker.appendChild(pickerTop);

    const list = el('div', { className: 'teacher-picker__list' });
    const state = new Map<number, { included: boolean; mandatory: boolean }>();
    for (const p of problems) {
      state.set(p.id, { included: false, mandatory: true });
    }
    if (detail) {
      for (const sp of detail.problems) {
        const item = state.get(sp.problemId);
        if (item) {
          item.included = true;
          item.mandatory = sp.isMandatory;
        }
      }
    }

    const rows: PickerRow[] = [];
    const updateCounters = (): void => {
      let included = 0;
      let mandatory = 0;
      for (const [, value] of state) {
        if (value.included) {
          included++;
          if (value.mandatory) mandatory++;
        }
      }
      counter.textContent = `Выбрано: ${included} · обязательных: ${mandatory} · дополнительных: ${included - mandatory}`;
    };

    const applyFilter = (): void => {
      const q = search.value.trim().toLowerCase();
      for (const row of rows) {
        const matches =
          !q ||
          [row.problem.title, row.problem.slug, row.problem.levelDisplay, row.problem.categoryDisplay]
            .join(' ')
            .toLowerCase()
            .includes(q);
        row.node.hidden = !matches;
      }
    };

    for (const problem of problems) {
      const rowState = state.get(problem.id) ?? { included: false, mandatory: true };
      const row = el('div', {
        className: 'teacher-picker__item',
        'data-testid': 'session-problem-row',
        'data-problem-id': String(problem.id),
      });
      const includeLabel = el('label', { className: 'teacher-picker__include' });
      const include = el('input', { type: 'checkbox', 'data-testid': 'session-problem-include' });
      include.checked = rowState.included;
      includeLabel.appendChild(include);
      const titleBox = el('div', { className: 'teacher-picker__title' });
      const titleLine = el('div', { className: 'teacher-picker__name' });
      titleLine.appendChild(el('span', { text: problem.title }));
      if (problem.archived) {
        const archived = el('span', { className: 'badge', text: 'архив' });
        archived.style.color = 'var(--text-3)';
        titleLine.appendChild(archived);
      }
      titleBox.appendChild(titleLine);
      titleBox.appendChild(el('div', { className: 'teacher-problem-title__slug', text: problem.slug }));
      includeLabel.appendChild(titleBox);
      row.appendChild(includeLabel);
      row.appendChild(levelBadge(problem.level, problem.levelDisplay));

      const mandatoryLabel = el('label', { className: 'teacher-check teacher-picker__mandatory' });
      const mandatory = el('input', { type: 'checkbox', 'data-testid': 'session-problem-mandatory' });
      mandatory.checked = rowState.mandatory;
      mandatory.disabled = !rowState.included;
      mandatoryLabel.appendChild(mandatory);
      mandatoryLabel.appendChild(el('span', { text: 'Обязательная' }));
      row.appendChild(mandatoryLabel);

      const updateRow = (): void => {
        row.classList.toggle('teacher-picker__item--included', include.checked);
        mandatory.disabled = !include.checked;
        rowState.included = include.checked;
        rowState.mandatory = mandatory.checked;
        state.set(problem.id, rowState);
        updateCounters();
      };
      include.addEventListener('change', () => {
        updateRow();
      });
      mandatory.addEventListener('change', updateRow);
      row.addEventListener('dblclick', () => {
        include.checked = !include.checked;
        updateRow();
      });
      rows.push({ problem, node: row, include, mandatory });
      list.appendChild(row);
      if (rowState.included) row.classList.add('teacher-picker__item--included');
    }
    picker.appendChild(list);
    pickerSection.appendChild(picker);

    selectAll.addEventListener('click', () => {
      for (const row of rows) {
        if (row.node.hidden) continue;
        row.include.checked = true;
        row.mandatory.checked = true;
        row.mandatory.disabled = false;
        row.node.classList.add('teacher-picker__item--included');
        const value = state.get(row.problem.id);
        if (value) {
          value.included = true;
          value.mandatory = true;
        }
      }
      updateCounters();
    });
    clearAll.addEventListener('click', () => {
      for (const row of rows) {
        row.include.checked = false;
        row.mandatory.disabled = true;
        row.node.classList.remove('teacher-picker__item--included');
        const value = state.get(row.problem.id);
        if (value) value.included = false;
      }
      updateCounters();
    });
    search.addEventListener('input', applyFilter);

    const pickerHint = el('div', { className: 'field__hint mb-2' });
    pickerHint.textContent =
      'Отметьте задачи, которые войдут в занятие. «Обязательная» — задача входит в обязательный минимум, иначе она дополнительная.';
    pickerSection.insertBefore(pickerHint, picker);
    content.appendChild(pickerSection);
    updateCounters();

    let saving = false;
    const showError = (message: string): void => {
      errorBox.textContent = message;
      errorBox.hidden = false;
      toast(message, 'warning');
    };

    async function save(close: () => void): Promise<void> {
      if (saving) return;
      const title = titleInput.value.trim();
      if (!title) {
        showError('Укажите название занятия.');
        return;
      }
      if (!startInput.value || !endInput.value) {
        showError('Укажите дату и время начала и окончания занятия.');
        return;
      }
      const startIso = fromLocalInputValue(startInput.value);
      const endIso = fromLocalInputValue(endInput.value);
      if (!startIso || !endIso) {
        showError('Некорректные дата или время занятия.');
        return;
      }
      if (new Date(endIso) <= new Date(startIso)) {
        showError('Время окончания должно быть позже времени начала.');
        return;
      }
      const selected: SessionUpsertPayload['problems'] = [];
      for (const row of rows) {
        if (!row.include.checked) continue;
        selected.push({ problemId: row.problem.id, isMandatory: row.mandatory.checked });
      }
      if (!selected.length) {
        showError('Выберите хотя бы одну задачу для занятия.');
        return;
      }
      const payload: SessionUpsertPayload = {
        groupId: Number(groupSelect.value),
        title,
        startTime: startIso,
        endTime: endIso,
        showRating: rating.input.checked,
        problems: selected,
      };
      saving = true;
      try {
        const saved = detail
          ? await teacherApi.updateSession(detail.id, payload)
          : await teacherApi.createSession(payload);
        highlightId = saved.id;
        toast(detail ? 'Занятие сохранено.' : 'Занятие создано.', 'success');
        close();
        await load(true);
      } catch (err) {
        toastFromError(err);
        showError(err instanceof Error ? err.message : 'Не удалось сохранить занятие.');
      } finally {
        saving = false;
      }
    }

    openModal({
      title: isNew ? 'Новое занятие' : `Редактирование: ${detail?.title ?? ''}`,
      content,
      size: 'xl',
      actions: [
        { label: 'Отмена', kind: 'ghost', onClick: (close) => close() },
        { label: isNew ? 'Создать занятие' : 'Сохранить', kind: 'primary', onClick: (close) => void save(close) },
      ],
    });
  }

  return {
    mount(target: HTMLElement): void {
      host = target;
      mounted = true;
      const section = el('div', { className: 'teacher-section' });
      const createBtn = el('button', {
        className: 'btn btn--primary',
        text: '＋ Создать занятие',
        'data-testid': 'session-create',
      });
      createBtn.addEventListener('click', () => void openSessionModal(null));
      const refreshBtn = el('button', { className: 'btn btn--ghost', text: '↻ Обновить' });
      refreshBtn.addEventListener('click', () => void load(true));

      section.appendChild(
        sectionHead({
          title: 'Занятия',
          subtitle: 'Расписание практических занятий, набор задач и досрочное завершение.',
          icon: '🗓️',
          actions: [refreshBtn, createBtn],
        }),
      );
      metaLabel = el('div', { className: 'teacher-list-meta' });
      section.appendChild(metaLabel);
      listHost = el('div');
      listHost.appendChild(loadingState('Загрузка занятий…'));
      section.appendChild(listHost);

      host.replaceChildren(section);
      void load(true);
    },
    unmount(): void {
      mounted = false;
      host = null;
    },
  };
}
