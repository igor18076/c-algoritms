// Модальные окна попытки: код, результаты проверки, ручная оценка,
// защита решения (устная защита + пошаговая визуализация трассы).
import { api } from '../api/api';
import { teacherApi, type TeacherSubmissionView } from '../api/teacher';
import {
  EXECUTION_STATUS_LABEL,
  type ExecutionResult,
  type ProblemView,
  type TestReport,
  type TraceEvent,
} from '../api/types';
import { openModal } from '../core/modal';
import { toast, toastFromError } from '../core/toast';
import { el, formatNumber, validateInputJson } from '../core/utils';
import {
  emptyState,
  errorState,
  formatUtcDateTime,
  loadingState,
  parseJsonSafe,
  setBusy,
  statusBadge,
} from './teacher-ui';

export interface AttemptOptions {
  onChanged?: () => void;
}

interface CodeView {
  wrap: HTMLElement;
  lines: HTMLElement[];
}

// ============================================================================
// Попытка студента
// ============================================================================

export function openAttemptModal(submissionId: number, options: AttemptOptions = {}): void {
  const content = el('div', { className: 'teacher-attempt' });
  content.appendChild(loadingState('Загрузка попытки…'));
  openModal({ title: `Попытка №${submissionId}`, content, size: 'xl' });

  void (async () => {
    try {
      const sub = (await api.submission(submissionId)) as TeacherSubmissionView;
      let problem: ProblemView | null = null;
      try {
        problem = await api.problem(sub.problemSlug);
      } catch {
        problem = null;
      }
      content.replaceChildren(renderAttempt(sub, problem, options));
    } catch (err) {
      content.replaceChildren(
        errorState(err instanceof Error ? err.message : 'Не удалось загрузить попытку.', () => {
          openAttemptModal(submissionId, options);
        }),
      );
    }
  })();
}

function renderAttempt(sub: TeacherSubmissionView, problem: ProblemView | null, options: AttemptOptions): HTMLElement {
  const wrap = el('div', { className: 'teacher-attempt' });

  // ---------- Шапка ----------
  const head = el('div', { className: 'teacher-attempt__head' });
  const titleBox = el('div', { className: 'teacher-attempt__title-box' });
  titleBox.appendChild(el('h3', { className: 'problem__title', text: `${sub.studentName} · ${sub.problemTitle}` }));
  const subLine = el('div', { className: 'teacher-attempt__sub' });
  subLine.appendChild(el('span', { className: 'mono', text: sub.problemSlug }));
  subLine.appendChild(el('span', { className: 'teacher-dot', text: '·' }));
  subLine.appendChild(el('span', { text: formatUtcDateTime(sub.createdAt) }));
  titleBox.appendChild(subLine);
  head.appendChild(titleBox);

  const badges = el('div', { className: 'teacher-attempt__badges' });
  badges.appendChild(statusBadge(sub.status, EXECUTION_STATUS_LABEL[sub.status] ?? sub.status));
  let reviewBadge: HTMLElement | null = null;
  if (sub.needsReview) {
    reviewBadge = el('span', { className: 'badge', text: 'Требует проверки' });
    reviewBadge.style.color = 'var(--warning)';
    badges.appendChild(reviewBadge);
  }
  head.appendChild(badges);
  wrap.appendChild(head);

  // ---------- Устная защита ----------
  wrap.appendChild(buildOralDefenseBlock(sub, options));

  // ---------- Результаты проверки ----------
  const report = parseJsonSafe<TestReport>(sub.reportJson);
  wrap.appendChild(el('h4', { className: 'problem__label', text: 'Результаты проверки' }));
  wrap.appendChild(renderReport(report));

  // ---------- Код ----------
  wrap.appendChild(el('h4', { className: 'problem__label', text: 'Код решения' }));
  const codeView = createCodeView(sub.code);
  wrap.appendChild(codeView.wrap);

  // ---------- Статистика трассы ----------
  const traceStats = extractTraceStats(sub.traceJson);
  if (traceStats) {
    wrap.appendChild(el('h4', { className: 'problem__label', text: 'Статистика трассировки' }));
    wrap.appendChild(renderMiniStats(traceStats));
  }

  // ---------- Визуализация решения ----------
  wrap.appendChild(buildVisualizeBlock(sub, problem));

  // ---------- Ручная оценка ----------
  wrap.appendChild(el('h4', { className: 'problem__label', text: 'Ручная оценка' }));
  wrap.appendChild(buildReviewForm(sub, report, reviewBadge, options));

  return wrap;
}

function buildOralDefenseBlock(sub: TeacherSubmissionView, options: AttemptOptions): HTMLElement {
  const block = el('div', { className: 'teacher-attempt__defense' });
  const label = el('label', { className: 'switch teacher-defense-switch' });
  const input = el('input', { type: 'checkbox', 'data-testid': 'oral-defense-toggle' });
  input.checked = !!sub.needsOralDefense;
  label.appendChild(input);
  label.appendChild(el('span', { className: 'switch__track' }));
  label.appendChild(el('span', { text: 'Требует устной защиты' }));
  block.appendChild(label);
  const status = el('span', { className: 'muted teacher-attempt__defense-hint' });
  status.textContent = input.checked
    ? 'Отмечено: решение нужно защитить устно.'
    : 'Отметьте, если студент должен защитить решение устно.';
  block.appendChild(status);

  input.addEventListener('change', async () => {
    input.disabled = true;
    const required = input.checked;
    try {
      const res = await teacherApi.oralDefense(sub.id, required);
      sub.needsOralDefense = res.needsOralDefense;
      input.checked = res.needsOralDefense;
      status.textContent = res.needsOralDefense
        ? 'Отмечено: решение нужно защитить устно.'
        : 'Отметка снята: устная защита не требуется.';
      toast(res.needsOralDefense ? 'Решение отправлено на устную защиту.' : 'Устная защита отменена.', 'success');
      options.onChanged?.();
    } catch (err) {
      input.checked = !required;
      toastFromError(err);
    } finally {
      input.disabled = false;
    }
  });
  return block;
}

function renderReport(report: TestReport | null): HTMLElement {
  const box = el('div');
  if (!report) {
    box.appendChild(el('div', { className: 'muted', text: 'Отчёт о проверке недоступен.' }));
    return box;
  }
  const summary = el('div', { className: 'teacher-attempt__report-summary' });
  summary.appendChild(el('span', { className: 'badge', text: `Пройдено ${report.passedCount} из ${report.totalCount}` }));
  if (report.score) {
    summary.appendChild(el('span', { className: 'badge', text: `Баллы: ${report.score.total} / ${report.score.maxTotal}` }));
    if (report.score.readability != null) {
      summary.appendChild(el('span', { className: 'badge', text: `Читаемость: ${report.score.readability}` }));
    }
  }
  if (report.tests && report.tests.length) {
    summary.appendChild(el('span', { className: 'badge', text: `Тестов: ${report.tests.length}` }));
  }
  box.appendChild(summary);

  if (report.tests && report.tests.length) {
    const list = el('div', { className: 'test-list teacher-attempt__tests' });
    for (const t of report.tests) {
      const item = el('div', { className: 'submission-item' });
      item.appendChild(el('span', { className: 'test-item__status', text: t.status === 'Accepted' ? '✅' : '❌' }));
      item.appendChild(
        el('span', {
          className: 'submission-item__info',
          text: t.isPublic ? t.name : `Скрытый тест · ${t.name}`,
        }),
      );
      item.appendChild(statusBadge(t.status, EXECUTION_STATUS_LABEL[t.status] ?? t.status));
      list.appendChild(item);
    }
    box.appendChild(list);
  }
  return box;
}

function extractTraceStats(traceJson: string | null | undefined): Record<string, unknown> | null {
  const trace = parseJsonSafe<Record<string, unknown>>(traceJson);
  if (!trace) return null;
  const stats = trace.stats;
  if (stats && typeof stats === 'object') return stats as Record<string, unknown>;
  const direct = ['comparisons', 'arrayReads', 'arrayWrites', 'swaps', 'iterations', 'methodCalls', 'maxDepth'];
  if (direct.some((key) => typeof trace[key] === 'number')) return trace;
  return null;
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
    const card = el('div', { className: 'stat-card' });
    card.appendChild(el('div', { className: 'stat-card__value', text: formatNumber(Number(v)) }));
    card.appendChild(el('div', { className: 'stat-card__label', text: label }));
    grid.appendChild(card);
  }
  return grid;
}

function buildReviewForm(
  sub: TeacherSubmissionView,
  report: TestReport | null,
  reviewBadge: HTMLElement | null,
  options: AttemptOptions,
): HTMLElement {
  const form = el('div', { className: 'teacher-review' });
  const readability = el('input', {
    className: 'input',
    type: 'number',
    min: '0',
    max: '20',
    placeholder: 'Читаемость (0–20)',
    'aria-label': 'Оценка читаемости',
  });
  if (report?.score?.readability != null) readability.value = String(report.score.readability);
  const algorithm = el('input', {
    className: 'input',
    type: 'number',
    min: '0',
    max: '40',
    placeholder: 'Алгоритм (0–40)',
    'aria-label': 'Оценка алгоритма',
  });
  if (report?.score?.algorithm != null) algorithm.value = String(report.score.algorithm);

  const send = el('button', { className: 'btn btn--primary', text: 'Сохранить оценку', 'data-testid': 'review-save' });
  send.addEventListener('click', async () => {
    const r = parseInt(readability.value, 10);
    const a = parseInt(algorithm.value, 10);
    if (Number.isNaN(r) || Number.isNaN(a)) {
      toast('Введите обе оценки.', 'warning');
      return;
    }
    if (r < 0 || r > 20 || a < 0 || a > 40) {
      toast('Читаемость — от 0 до 20, алгоритм — от 0 до 40.', 'warning');
      return;
    }
    setBusy(send, true, 'Сохранение…');
    try {
      await api.reviewSubmission(sub.id, r, a);
      sub.needsReview = false;
      reviewBadge?.remove();
      toast('Оценка сохранена.', 'success');
      options.onChanged?.();
    } catch (err) {
      toastFromError(err);
    } finally {
      setBusy(send, false);
    }
  });
  form.append(readability, algorithm, send);
  return form;
}

// ============================================================================
// Визуализация решения (защита)
// ============================================================================

function buildVisualizeBlock(sub: TeacherSubmissionView, problem: ProblemView | null): HTMLElement {
  const block = el('div', { className: 'teacher-attempt__block', 'data-testid': 'defense-block' });
  block.appendChild(el('h4', { className: 'problem__label', text: 'Визуализация решения студента' }));
  block.appendChild(
    el('p', {
      className: 'teacher-hint',
      text: 'Введите входные данные как JSON-массив аргументов метода — код попытки будет выполнен с полной трассировкой.',
    }),
  );

  const defaultInput = problem?.publicTests?.[0]?.input ?? '[]';
  const input = el('textarea', {
    className: 'input textarea teacher-input-json',
    rows: '3',
    placeholder: '[[5,3,1,4],3]',
    'aria-label': 'Входные данные для визуализации',
    'data-testid': 'defense-input',
  });
  input.value = defaultInput;
  block.appendChild(input);

  if (problem?.publicTests?.length) {
    block.appendChild(
      el('div', { className: 'field__hint', text: `Например, открытый тест «${problem.publicTests[0].name}»: ${problem.publicTests[0].input}` }),
    );
  }

  const row = el('div', { className: 'teacher-attempt__row' });
  const run = el('button', { className: 'btn btn--primary', text: '▶ Показать трассировку', 'data-testid': 'visualize-run' });
  const status = el('span', { className: 'muted teacher-attempt__status' });
  row.append(run, status);
  block.appendChild(row);

  const resultHost = el('div', { className: 'teacher-attempt__viz-result' });
  block.appendChild(resultHost);

  run.addEventListener('click', async () => {
    const valid = validateInputJson(input.value);
    if (!valid.ok) {
      toast(valid.error ?? 'Некорректные входные данные.', 'warning');
      status.textContent = valid.error ?? '';
      return;
    }
    setBusy(run, true, 'Выполняем…');
    status.textContent = '';
    resultHost.replaceChildren(loadingState('Выполняем код студента и строим трассу…'));
    try {
      const result = await teacherApi.visualize(sub.id, valid.json!);
      const codeView = createCodeView(sub.code, true);
      resultHost.replaceChildren(renderTrace(result, codeView, valid.json!, problem));
      status.textContent = `Готово за ${result.timeMs} мс`;
      requestAnimationFrame(() => {
        resultHost.scrollIntoView({ block: 'nearest' });
      });
    } catch (err) {
      resultHost.replaceChildren(
        el('div', { className: 'teacher-form-error', text: err instanceof Error ? err.message : 'Не удалось выполнить код.' }),
      );
      toastFromError(err);
    } finally {
      setBusy(run, false);
    }
  });

  return block;
}

interface TraceFrame {
  event: TraceEvent;
  arrayState: number[] | null;
  vars: { name: string; value: string }[];
  kind: string;
  text: string;
}

const TRACE_TYPE_RU: Record<string, string> = {
  Line: 'Строка',
  ArrayRead: 'Чтение массива',
  ArrayWrite: 'Запись в массив',
  Swap: 'Обмен элементов',
  Compare: 'Сравнение',
  VariableSet: 'Изменение переменной',
  Branch: 'Ветвление',
  LoopIteration: 'Итерация цикла',
  MethodEnter: 'Вход в метод',
  MethodExit: 'Выход из метода',
  Return: 'Возврат значения',
  ExceptionThrown: 'Исключение',
  Snapshot: 'Снимок массива',
};

function fmtValue(value: unknown): string {
  if (value == null) return '—';
  if (typeof value === 'boolean') return value ? 'истина' : 'ложь';
  if (typeof value === 'string') return value;
  return String(value);
}

function describeEvent(event: TraceEvent): { kind: string; text: string } {
  const kind = TRACE_TYPE_RU[event.type] ?? event.type;
  switch (event.type) {
    case 'MethodEnter':
      return { kind, text: `Вход в метод ${event.method ?? '—'}` };
    case 'MethodExit':
      return { kind, text: `Выход из метода ${event.method ?? '—'}` };
    case 'Return':
      return { kind, text: `Возврат значения ${fmtValue(event.value)}` };
    case 'VariableSet':
      return {
        kind,
        text: `Переменная ${event.name ?? '—'} = ${fmtValue(event.stringValue ?? event.value)}${event.varType ? ` (${event.varType})` : ''}`,
      };
    case 'Compare':
      return {
        kind,
        text: `Сравнение: ${fmtValue(event.left)} ${event.op ?? ''} ${fmtValue(event.right)} → ${fmtValue(event.result)}`,
      };
    case 'ArrayRead':
      return { kind, text: `Чтение ${event.array ?? 'array'}[${fmtValue(event.index)}] = ${fmtValue(event.value)}` };
    case 'ArrayWrite':
      return {
        kind,
        text: `Запись ${event.array ?? 'array'}[${fmtValue(event.index)}] = ${fmtValue(event.newValue ?? event.value)}`,
      };
    case 'Swap':
      return {
        kind,
        text: `Обмен ${event.array ?? 'array'}[${fmtValue(event.indexA)}] ↔ [${fmtValue(event.indexB)}]`,
      };
    case 'Branch':
      return { kind, text: `Ветвление: условие ${fmtValue(event.result)}` };
    case 'LoopIteration':
      return {
        kind,
        text: `Итерация ${fmtValue(event.iteration)} цикла (строка ${fmtValue(event.loopLine ?? event.line)})`,
      };
    case 'ExceptionThrown':
      return { kind, text: `Исключение ${event.exceptionType ?? ''}: ${event.message ?? ''}`.trim() };
    case 'Snapshot':
      return { kind, text: `Снимок массива (${event.array ?? 'array'})` };
    default:
      return { kind, text: `Строка ${event.line}` };
  }
}

function buildFrames(trace: TraceEvent[]): TraceFrame[] {
  const frames: TraceFrame[] = [];
  let snapshot: number[] | null = null;
  const vars = new Map<string, string>();
  for (const event of trace) {
    if (Array.isArray(event.snapshot)) snapshot = [...event.snapshot];
    if (event.type === 'VariableSet' && event.name) {
      vars.set(event.name, fmtValue(event.stringValue ?? event.value));
    }
    const described = describeEvent(event);
    frames.push({
      event,
      arrayState: snapshot ? [...snapshot] : null,
      vars: [...vars.entries()].map(([name, value]) => ({ name, value })),
      kind: described.kind,
      text: described.text,
    });
  }
  return frames;
}

function initialArrayFromInput(inputJson: string): number[] | null {
  const parsed = parseJsonSafe<unknown>(inputJson);
  if (!Array.isArray(parsed)) return null;
  for (const arg of parsed) {
    if (Array.isArray(arg) && arg.every((v) => typeof v === 'number')) return arg as number[];
  }
  return null;
}

function arrayRoles(event: TraceEvent): Map<number, string> {
  const roles = new Map<number, string>();
  if (event.type === 'ArrayRead' && event.index != null) roles.set(event.index, 'read');
  if (event.type === 'ArrayWrite' && event.index != null) roles.set(event.index, 'write');
  if (event.type === 'Swap') {
    if (event.indexA != null) roles.set(event.indexA, 'write');
    if (event.indexB != null) roles.set(event.indexB, 'write');
  }
  if (event.type === 'Compare') {
    for (const index of [event.index, event.indexA, event.indexB]) {
      if (index != null) roles.set(index, 'compare');
    }
  }
  return roles;
}

function renderTrace(
  result: ExecutionResult,
  code: CodeView,
  inputJson: string,
  problem: ProblemView | null,
): HTMLElement {
  const trace = result.trace ?? [];
  const frames = buildFrames(trace);
  const fallbackArray = initialArrayFromInput(inputJson);
  const hasSnapshots = frames.some((f) => f.arrayState != null);

  const wrap = el('div', { className: 'teacher-trace', 'data-testid': 'trace-player' });

  // Баннер статуса.
  const banner = el('div', { className: `status-banner ${result.status === 'Accepted' ? 'status-banner--ok' : 'status-banner--error'}` });
  banner.appendChild(el('span', { className: 'status-banner__icon', text: result.status === 'Accepted' ? '✅' : '⛔' }));
  const bannerText = el('div');
  bannerText.appendChild(el('div', { className: 'status-banner__title', text: result.statusMessage || EXECUTION_STATUS_LABEL[result.status] }));
  if (result.exceptionMessage) {
    bannerText.appendChild(
      el('div', {
        className: 'status-banner__sub',
        text: `${result.exceptionType ?? 'Исключение'}${result.exceptionLine != null ? ` (строка ${result.exceptionLine})` : ''}: ${result.exceptionMessage}`,
      }),
    );
  }
  bannerText.appendChild(
    el('div', {
      className: 'status-banner__sub',
      text: `Время выполнения: ${result.timeMs} мс${result.resultJson ? ` · результат: ${result.resultJson}` : ''}`,
    }),
  );
  banner.appendChild(bannerText);
  wrap.appendChild(banner);

  if (!frames.length) {
    const empty = el('div', { className: 'teacher-trace__empty' });
    empty.appendChild(el('div', { className: 'state__icon', text: '🧭' }));
    empty.appendChild(
      el('div', {
        className: 'state__text',
        text: 'Трасса пуста: код завершился без событий или не выполнился. Проверьте входные данные и код решения.',
      }),
    );
    if (result.output) empty.appendChild(el('pre', { className: 'console-box', text: result.output }));
    wrap.appendChild(empty);
    return wrap;
  }

  // Заголовок с метриками.
  const head = el('div', { className: 'teacher-trace__head' });
  head.appendChild(statusBadge(result.status, EXECUTION_STATUS_LABEL[result.status] ?? result.status));
  head.appendChild(el('span', { className: 'badge', text: `Событий: ${result.stats?.events ?? frames.length}` }));
  for (const [key, label] of [
    ['comparisons', 'сравнений'],
    ['arrayReads', 'чтений'],
    ['arrayWrites', 'записей'],
    ['swaps', 'обменов'],
    ['iterations', 'итераций'],
  ] as [keyof NonNullable<ExecutionResult['stats']>, string][]) {
    const value = result.stats?.[key];
    if (typeof value === 'number') head.appendChild(el('span', { className: 'badge', text: `${value} ${label}` }));
  }
  if (result.traceTruncated) head.appendChild(el('span', { className: 'badge', text: 'трасса усечена' }));
  wrap.appendChild(head);

  // Основная сетка: код + состояние.
  const grid = el('div', { className: 'teacher-trace__grid' });

  const codePane = el('div', { className: 'teacher-trace__pane' });
  codePane.appendChild(el('div', { className: 'teacher-trace__pane-title', text: 'Код (подсветка текущей строки)' }));
  codePane.appendChild(code.wrap);
  grid.appendChild(codePane);

  const statePane = el('div', { className: 'teacher-trace__pane teacher-trace__state' });
  const arrayTitle = el('div', { className: 'teacher-trace__pane-title', text: 'Состояние массива' });
  arrayTitle.appendChild(el('span', { className: 'teacher-trace__source' }));
  statePane.appendChild(arrayTitle);
  const arrayHost = el('div', { className: 'teacher-trace__array' });
  statePane.appendChild(arrayHost);
  statePane.appendChild(el('div', { className: 'teacher-trace__pane-title', text: 'Переменные' }));
  const varsHost = el('div', { className: 'teacher-vars' });
  statePane.appendChild(varsHost);
  const desc = el('div', { className: 'teacher-trace__desc', 'data-testid': 'trace-description' });
  statePane.appendChild(desc);
  grid.appendChild(statePane);
  wrap.appendChild(grid);

  // Управление.
  const controls = el('div', { className: 'teacher-trace__controls' });
  const prev = el('button', { className: 'player__btn', text: '◀', title: 'Шаг назад', 'aria-label': 'Шаг назад' });
  const play = el('button', { className: 'player__btn player__btn--primary', text: '▶', title: 'Воспроизведение', 'aria-label': 'Воспроизведение' });
  const next = el('button', { className: 'player__btn', text: '▶', title: 'Шаг вперёд', 'aria-label': 'Шаг вперёд' });
  const slider = el('input', {
    className: 'player__slider teacher-trace__slider',
    type: 'range',
    min: '0',
    max: String(Math.max(0, frames.length - 1)),
    value: '0',
    'aria-label': 'Шаг трассировки',
  });
  const counter = el('span', { className: 'teacher-trace__counter' });
  controls.append(prev, play, next, slider, counter);
  wrap.appendChild(controls);

  let step = 0;
  let playTimer: ReturnType<typeof setInterval> | null = null;

  const stopPlay = (): void => {
    if (playTimer) {
      clearInterval(playTimer);
      playTimer = null;
    }
    play.textContent = '▶';
    play.title = 'Воспроизведение';
  };

  function update(): void {
    const frame = frames[step];
    if (!frame) return;

    // Подсветка строки.
    for (const line of code.lines) line.classList.remove('teacher-code__line--active');
    const lineIndex = frame.event.line - 1;
    const activeLine = lineIndex >= 0 ? code.lines[lineIndex] : undefined;
    if (activeLine) {
      activeLine.classList.add('teacher-code__line--active');
      const host = code.wrap;
      const top = activeLine.offsetTop - host.clientHeight / 2 + activeLine.clientHeight / 2;
      host.scrollTop = Math.max(0, top);
    }

    // Массив.
    const values = frame.arrayState ?? fallbackArray;
    renderArray(arrayHost, values, frame.event);
    const source = arrayTitle.querySelector<HTMLElement>('.teacher-trace__source');
    if (source) {
      source.textContent =
        frame.arrayState != null ? '' : hasSnapshots ? 'до первого снимка' : fallbackArray ? 'исходные данные' : '';
    }

    // Переменные.
    varsHost.replaceChildren();
    if (!frame.vars.length) {
      varsHost.appendChild(el('span', { className: 'muted', text: 'Переменные не отслеживаются' }));
    } else {
      for (const v of frame.vars.slice(-12)) {
        const chip = el('span', { className: 'teacher-var' });
        chip.appendChild(el('span', { className: 'teacher-var__name', text: v.name }));
        chip.appendChild(el('span', { className: 'teacher-var__value', text: v.value }));
        varsHost.appendChild(chip);
      }
    }

    // Описание события.
    desc.replaceChildren();
    desc.appendChild(el('div', { className: 'teacher-trace__kind', text: frame.kind }));
    desc.appendChild(el('div', { className: 'teacher-trace__text', text: frame.text }));
    desc.appendChild(
      el('div', {
        className: 'teacher-trace__meta',
        text: `Строка ${frame.event.line} · шаг ${step + 1} из ${frames.length}${frame.event.method ? ` · метод ${frame.event.method}` : ''}`,
      }),
    );

    counter.textContent = `Шаг ${step + 1} / ${frames.length}`;
    slider.value = String(step);
    prev.disabled = step === 0;
    next.disabled = step >= frames.length - 1;
  }

  function goTo(nextStep: number): void {
    step = Math.max(0, Math.min(frames.length - 1, nextStep));
    update();
  }

  function manualGo(nextStep: number): void {
    stopPlay();
    goTo(nextStep);
  }

  prev.addEventListener('click', () => manualGo(step - 1));
  next.addEventListener('click', () => manualGo(step + 1));
  slider.addEventListener('input', () => manualGo(parseInt(slider.value, 10)));
  play.addEventListener('click', () => {
    if (playTimer) {
      stopPlay();
      return;
    }
    if (step >= frames.length - 1) goTo(0);
    playTimer = setInterval(() => {
      if (!wrap.isConnected) {
        stopPlay();
        return;
      }
      if (step >= frames.length - 1) {
        stopPlay();
        return;
      }
      goTo(step + 1);
    }, 550);
    play.textContent = '⏸';
    play.title = 'Пауза';
  });

  update();
  if (problem) {
    wrap.dataset.problem = problem.slug;
  }
  return wrap;
}

function renderArray(host: HTMLElement, values: number[] | null, event: TraceEvent): void {
  host.replaceChildren();
  if (!values) {
    host.appendChild(el('div', { className: 'muted teacher-trace__array-empty', text: 'Массив не отслеживается в этой трассе.' }));
    return;
  }
  if (!values.length) {
    host.appendChild(el('div', { className: 'muted teacher-trace__array-empty', text: 'Массив пуст.' }));
    return;
  }
  const roles = arrayRoles(event);
  const row = el('div', { className: 'teacher-array' });
  values.forEach((value, index) => {
    const cellWrap = el('div', { className: 'teacher-array__wrap', title: `${event.array ?? 'array'}[${index}] = ${value}` });
    const cell = el('div', { className: 'teacher-array__cell', text: String(value) });
    const role = roles.get(index);
    if (role) cell.classList.add(`teacher-array__cell--${role}`);
    cellWrap.appendChild(cell);
    cellWrap.appendChild(el('div', { className: 'teacher-array__index', text: String(index) }));
    row.appendChild(cellWrap);
  });
  host.appendChild(row);
}

// ============================================================================
// Сохранённый код студента (из раздела «Активность»)
// ============================================================================

export async function openSavedCodeModal(studentId: number, slug: string): Promise<void> {
  const content = el('div');
  content.appendChild(loadingState('Загрузка сохранённого кода…'));
  openModal({ title: 'Сохранённый код', content, size: 'lg' });
  try {
    const saved = await teacherApi.savedCode(studentId, slug);
    if (!saved.code) {
      content.replaceChildren(
        emptyState('💾', 'Код ещё не сохранён', `Студент ${saved.studentName} пока не сохранял решение по задаче «${saved.problemTitle}».`),
      );
      return;
    }
    const wrap = el('div', { className: 'teacher-saved-code' });
    const head = el('div', { className: 'teacher-attempt__head' });
    const box = el('div');
    box.appendChild(el('h3', { className: 'problem__title', text: `${saved.studentName} · ${saved.problemTitle}` }));
    box.appendChild(
      el('div', {
        className: 'teacher-attempt__sub',
        text: `${saved.problemSlug}${saved.updatedAt ? ` · сохранено ${formatUtcDateTime(saved.updatedAt)}` : ''}`,
      }),
    );
    head.appendChild(box);
    wrap.appendChild(head);
    const code = createCodeView(saved.code);
    wrap.appendChild(code.wrap);
    content.replaceChildren(wrap);
  } catch (err) {
    content.replaceChildren(errorState(err instanceof Error ? err.message : 'Не удалось загрузить код.'));
  }
}

// ============================================================================

function createCodeView(code: string, compact = false): CodeView {
  const wrap = el('div', { className: `teacher-code${compact ? ' teacher-code--compact' : ''}` });
  const lines: HTMLElement[] = [];
  const rows = (code || '// Код не сохранён').split('\n');
  rows.forEach((text, index) => {
    const row = el('div', { className: 'teacher-code__line' });
    row.appendChild(el('span', { className: 'teacher-code__num', text: String(index + 1) }));
    row.appendChild(el('span', { className: 'teacher-code__text', text: text.length ? text : ' ' }));
    wrap.appendChild(row);
    lines.push(row);
  });
  return { wrap, lines };
}
