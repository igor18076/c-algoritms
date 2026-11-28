// Общие UI-хелперы и контекст разделов панели преподавателя.
import type { ExecutionStatus, ProblemCategory, ProblemLevel } from '../api/types';
import type { GroupView, ProblemEditorView } from '../api/teacher';
import { el } from '../core/utils';

/** Общий контекст, который создаёт teacher.ts и передаёт разделам. */
export interface TeacherContext {
  loadProblems(force?: boolean): Promise<ProblemEditorView[]>;
  loadGroups(force?: boolean): Promise<GroupView[]>;
  invalidateProblems(): void;
  invalidateGroups(): void;
  openAttempt(submissionId: number, onChanged?: () => void): void;
  openSavedCode(studentId: number, slug: string): void;
}

/** Раздел панели (вкладка). */
export interface TeacherSection {
  mount(host: HTMLElement): void | Promise<void>;
  unmount(): void;
}

// ---------- Заголовки и состояния ----------

export function sectionHead(opts: {
  title: string;
  subtitle?: string;
  actions?: HTMLElement[];
  icon?: string;
}): HTMLElement {
  const head = el('div', { className: 'teacher-section__head' });
  const titles = el('div', { className: 'teacher-section__titles' });
  const titleRow = el('div', { className: 'teacher-section__title-row' });
  if (opts.icon) titleRow.appendChild(el('span', { className: 'teacher-section__icon', text: opts.icon }));
  titleRow.appendChild(el('h2', { className: 'teacher-section__title', text: opts.title }));
  titles.appendChild(titleRow);
  if (opts.subtitle) titles.appendChild(el('p', { className: 'teacher-section__sub', text: opts.subtitle }));
  head.appendChild(titles);
  if (opts.actions && opts.actions.length) {
    const actions = el('div', { className: 'teacher-section__actions' });
    for (const a of opts.actions) actions.appendChild(a);
    head.appendChild(actions);
  }
  return head;
}

export function loadingState(text = 'Загрузка…'): HTMLElement {
  return el('div', { className: 'state' }, [
    el('div', { className: 'spinner spinner--lg' }),
    el('div', { className: 'state__text', text }),
  ]);
}

export function emptyState(icon: string, title: string, text?: string): HTMLElement {
  const wrap = el('div', { className: 'state' });
  wrap.appendChild(el('div', { className: 'state__icon', text: icon }));
  wrap.appendChild(el('div', { className: 'state__title', text: title }));
  if (text) wrap.appendChild(el('div', { className: 'state__text', text }));
  return wrap;
}

export function errorState(message: string, retry?: () => void): HTMLElement {
  const wrap = el('div', { className: 'state' });
  wrap.appendChild(el('div', { className: 'state__icon', text: '⚠️' }));
  wrap.appendChild(el('div', { className: 'state__title', text: 'Не удалось загрузить данные' }));
  wrap.appendChild(el('div', { className: 'state__text', text: message }));
  if (retry) {
    const btn = el('button', { className: 'btn btn--primary btn--sm', text: 'Повторить' });
    btn.addEventListener('click', retry);
    wrap.appendChild(btn);
  }
  return wrap;
}

// ---------- Бейджи ----------

export function badge(text: string, opts?: { color?: string; title?: string; className?: string }): HTMLElement {
  const b = el('span', { className: `badge badge--dot ${opts?.className ?? ''}`.trim(), text });
  if (opts?.color) b.style.color = opts.color;
  if (opts?.title) b.title = opts.title;
  return b;
}

const LEVEL_RU: Record<ProblemLevel, string> = {
  Beginner: 'Начальный',
  Basic: 'Базовый',
  Intermediate: 'Средний',
  Advanced: 'Повышенный',
};

const LEVEL_COLOR_MAP: Record<ProblemLevel, string> = {
  Beginner: '#22c55e',
  Basic: '#3b82f6',
  Intermediate: '#eab308',
  Advanced: '#ef4444',
};

const CATEGORY_RU: Record<ProblemCategory, string> = {
  Search: 'Поиск',
  Sorting: 'Сортировка',
  Array: 'Массивы',
};

const CATEGORY_ICON: Record<ProblemCategory, string> = {
  Search: '🔍',
  Sorting: '🔀',
  Array: '🧮',
};

export function levelLabel(level: ProblemLevel): string {
  return LEVEL_RU[level] ?? String(level);
}

export function levelColor(level: ProblemLevel): string {
  return LEVEL_COLOR_MAP[level] ?? '#9ca3af';
}

export function levelBadge(level: ProblemLevel, display?: string): HTMLElement {
  return badge(display || levelLabel(level), { color: levelColor(level), className: 'teacher-level-badge' });
}

export function categoryLabel(category: ProblemCategory): string {
  return CATEGORY_RU[category] ?? String(category);
}

export function categoryBadge(category: ProblemCategory, display?: string): HTMLElement {
  const b = el('span', { className: 'badge', text: `${CATEGORY_ICON[category] ?? ''} ${display || categoryLabel(category)}`.trim() });
  return b;
}

const STATUS_COLOR: Record<string, string> = {
  Accepted: '#22c55e',
  WrongAnswer: '#ef4444',
  CompilationError: '#ef4444',
  RuntimeError: '#ef4444',
  TimeLimitExceeded: '#eab308',
  MemoryLimitExceeded: '#eab308',
  ConstraintViolation: '#eab308',
  InternalError: '#ef4444',
};

export function statusColor(status: ExecutionStatus): string {
  return STATUS_COLOR[status] ?? '#9ca3af';
}

/** Бейдж статуса выполнения с русской подписью. */
export function statusBadge(status: ExecutionStatus, label?: string, title?: string): HTMLElement {
  return badge(label ?? String(status), { color: statusColor(status), title, className: 'teacher-status-badge' });
}

// ---------- Кнопки ----------

export function setBusy(button: HTMLButtonElement, busy: boolean, busyText = 'Подождите…'): void {
  if (busy) {
    if (!button.dataset.idleText) button.dataset.idleText = button.textContent ?? '';
    button.disabled = true;
    button.textContent = busyText;
  } else {
    button.disabled = false;
    if (button.dataset.idleText) {
      button.textContent = button.dataset.idleText;
      delete button.dataset.idleText;
    }
  }
}

// ---------- Поля формы ----------

export interface InputOptions {
  type?: string;
  value?: string;
  placeholder?: string;
  className?: string;
  min?: string;
  max?: string;
  step?: string;
  id?: string;
  name?: string;
  autocomplete?: string;
}

export function inputEl(opts: InputOptions = {}): HTMLInputElement {
  const input = el('input', {
    className: opts.className ?? 'input',
    type: opts.type ?? 'text',
    placeholder: opts.placeholder ?? '',
    autocomplete: opts.autocomplete ?? 'off',
  });
  if (opts.value != null) input.value = opts.value;
  if (opts.min != null) input.min = opts.min;
  if (opts.max != null) input.max = opts.max;
  if (opts.step != null) input.step = opts.step;
  if (opts.id) input.id = opts.id;
  if (opts.name) input.name = opts.name;
  return input;
}

export function textareaEl(opts: { value?: string; rows?: number; placeholder?: string; className?: string; mono?: boolean } = {}): HTMLTextAreaElement {
  const ta = el('textarea', {
    className: `${opts.className ?? 'input textarea'}${opts.mono === false ? '' : ''}`,
    rows: String(opts.rows ?? 3),
    placeholder: opts.placeholder ?? '',
  });
  ta.value = opts.value ?? '';
  return ta;
}

export function selectEl(
  options: { value: string; label: string }[],
  value?: string,
  className = 'select',
): HTMLSelectElement {
  const select = el('select', { className });
  for (const option of options) {
    const opt = el('option', { value: option.value, text: option.label });
    select.appendChild(opt);
  }
  if (value != null) select.value = value;
  return select;
}

export function fieldWrap(label: string, control: HTMLElement, hint?: string): HTMLElement {
  const wrap = el('div', { className: 'field' });
  wrap.appendChild(el('label', { className: 'field__label', text: label }));
  wrap.appendChild(control);
  if (hint) wrap.appendChild(el('div', { className: 'field__hint', text: hint }));
  return wrap;
}

export function checkboxEl(labelText: string, checked: boolean, className = 'teacher-check'): { wrap: HTMLElement; input: HTMLInputElement } {
  const wrap = el('label', { className });
  const input = el('input', { type: 'checkbox' });
  input.checked = checked;
  wrap.appendChild(input);
  wrap.appendChild(el('span', { text: labelText }));
  return { wrap, input };
}

export function formSection(legend: string, body: HTMLElement, extra?: HTMLElement): HTMLElement {
  const section = el('section', { className: 'teacher-form__section' });
  const head = el('div', { className: 'teacher-form__legend' });
  head.appendChild(el('span', { text: legend }));
  if (extra) head.appendChild(extra);
  section.appendChild(head);
  section.appendChild(body);
  return section;
}

// ---------- Даты (сервер отдаёт UTC без суффикса Z) ----------

const HAS_ZONE = /(?:Z|[+-]\d{2}:?\d{2})$/i;

/** Разбирает дату API как UTC (SQLite теряет DateTimeKind). */
export function toUtcDate(iso: string): Date {
  if (!iso) return new Date(Number.NaN);
  return new Date(HAS_ZONE.test(iso) ? iso : `${iso}Z`);
}

export function formatUtcDateTime(iso: string): string {
  const d = toUtcDate(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleString('ru-RU', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function formatUtcTime(iso: string): string {
  const d = toUtcDate(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' });
}

/** Значение для <input type="datetime-local"> (локальное время). */
export function toLocalInputValue(iso: string): string {
  const d = toUtcDate(iso);
  if (Number.isNaN(d.getTime())) return '';
  const pad = (n: number): string => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/** Локальное значение datetime-local → UTC ISO для сервера. */
export function fromLocalInputValue(value: string): string {
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return '';
  return d.toISOString();
}

export function defaultSessionStart(): string {
  const d = new Date(Date.now() + 5 * 60_000);
  d.setSeconds(0, 0);
  return toLocalInputValue(d.toISOString());
}

export function defaultSessionEnd(): string {
  const d = new Date(Date.now() + 95 * 60_000);
  d.setSeconds(0, 0);
  return toLocalInputValue(d.toISOString());
}

export function sessionState(session: { startTime: string; endTime: string; isActive: boolean }): {
  label: string;
  color: string;
  kind: 'active' | 'planned' | 'ended';
} {
  const now = Date.now();
  const start = toUtcDate(session.startTime).getTime();
  const end = toUtcDate(session.endTime).getTime();
  if (session.isActive || (start <= now && now <= end)) return { label: 'Идёт сейчас', color: '#22c55e', kind: 'active' };
  if (end < now) return { label: 'Завершено', color: '#9ca3af', kind: 'ended' };
  return { label: 'Запланировано', color: '#3b82f6', kind: 'planned' };
}

// ---------- Разное ----------

export function parseJsonSafe<T>(raw: string | null | undefined): T | null {
  if (!raw) return null;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

export async function copyText(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    /* переходим к запасному способу */
  }
  try {
    const ta = el('textarea', { className: 'teacher-clipboard-fallback' });
    ta.value = text;
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand('copy');
    ta.remove();
    return ok;
  } catch {
    return false;
  }
}

/** Небольшая подпись-разделитель с количеством. */
export function countLabel(count: number, one: string, few: string, many: string): string {
  const mod10 = count % 10;
  const mod100 = count % 100;
  if (mod10 === 1 && mod100 !== 11) return `${count} ${one}`;
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) return `${count} ${few}`;
  return `${count} ${many}`;
}
