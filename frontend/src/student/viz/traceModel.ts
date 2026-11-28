// Реконструкция состояния исполнения из журнала трассировки.
// Начальный массив берётся из входных данных, далее применяются дельты
// (ArrayWrite, Swap) и контрольные снимки (Snapshot). Поддерживается перемотка:
// все кадры предвычисляются один раз, состояние хранится copy-on-write.
import type { TraceEvent } from '../../api/types';

export type HighlightRole = 'read' | 'write' | 'compare' | 'pivot' | 'sorted' | 'excluded';

export interface Highlight {
  index: number;
  role: HighlightRole;
}

export interface VariableFrame {
  name: string;
  type: string;
  value: string;
}

export interface Frame {
  index: number;
  seq: number;
  event: TraceEvent;
  line: number;
  array: number[];
  highlights: Highlight[];
  variables: VariableFrame[];
  callStack: string[];
  returnValue: string | null;
  description: string;
}

export interface TraceModelOptions {
  arrayParam: string;
  mode: 'bars' | 'cells';
  showSorted: boolean;
}

export interface TraceModel {
  frames: Frame[];
  arrayName: string;
  arrayLength: number;
  truncated: boolean;
  eventCount: number;
}

// Переменные, по именам которых определяем исключённую область и опорный элемент.
const LEFT_NAMES = /^(left|lo|low|start|begin|l|leftindex|leftidx)$/i;
const RIGHT_NAMES = /^(right|hi|high|end|r|rightindex|rightidx)$/i;
const PIVOT_NAMES = /^(pivot|piv|p|pivotindex|pivotidx|pi)$/i;

export function buildTraceModel(
  events: TraceEvent[],
  initialArray: number[],
  options: TraceModelOptions,
): TraceModel {
  const sortedCopy = options.showSorted ? [...initialArray].sort((a, b) => a - b) : null;

  let currentArray = initialArray.slice();
  const variables = new Map<string, VariableFrame>();
  const callStack: string[] = [];
  let returnValue: string | null = null;
  let line = 0;

  const frames: Frame[] = [];

  const snapshotVars = (): VariableFrame[] => [...variables.values()];

  const pushFrame = (
    index: number,
    event: TraceEvent,
    highlights: Highlight[],
    description: string,
  ): void => {
    const merged = computeHighlights(currentArray, highlights, variables, sortedCopy);
    frames.push({
      index,
      seq: event.seq,
      event,
      line: event.line || line,
      array: currentArray,
      highlights: merged,
      variables: snapshotVars(),
      callStack: callStack.slice(),
      returnValue,
      description,
    });
  };

  for (let i = 0; i < events.length; i++) {
    const e = events[i];
    line = e.line || line;

    switch (e.type) {
      case 'Line':
        pushFrame(i, e, [], `Строка ${e.line}`);
        break;

      case 'ArrayRead': {
        const idx = e.index ?? 0;
        const hl: Highlight[] = e.index != null ? [{ index: idx, role: 'read' }] : [];
        pushFrame(i, e, hl, `Чтение ${e.array}[${idx}] = ${e.value ?? '—'}`);
        break;
      }

      case 'ArrayWrite': {
        const idx = e.index ?? 0;
        if (idx >= 0 && idx < currentArray.length) {
          currentArray = currentArray.slice();
          currentArray[idx] = e.newValue ?? 0;
        }
        pushFrame(i, e, [{ index: idx, role: 'write' }], `Запись ${e.array}[${idx}] ← ${e.newValue ?? '—'} (было ${e.oldValue ?? '—'})`);
        break;
      }

      case 'Swap': {
        const a = e.indexA ?? 0;
        const b = e.indexB ?? 0;
        currentArray = currentArray.slice();
        if (a >= 0 && a < currentArray.length && b >= 0 && b < currentArray.length) {
          const tmp = currentArray[a];
          currentArray[a] = currentArray[b];
          currentArray[b] = tmp;
        }
        pushFrame(i, e, [
          { index: a, role: 'write' },
          { index: b, role: 'write' },
        ], `Обмен ${e.array}[${a}] ↔ ${e.array}[${b}] (${e.valueA ?? '—'} ↔ ${e.valueB ?? '—'})`);
        break;
      }

      case 'Compare': {
        pushFrame(i, e, [], `Сравнение ${e.left ?? '—'} ${e.op ?? ''} ${e.right ?? '—'} → ${e.result ? 'true' : 'false'}`);
        break;
      }

      case 'VariableSet': {
        const name = e.name ?? 'var';
        const value = formatVarValue(e);
        const type = e.varType || guessType(e);
        variables.set(name, { name, type, value });
        pushFrame(i, e, [], `${type} ${name} = ${value}`);
        break;
      }

      case 'Branch': {
        pushFrame(i, e, [], `Условие «${e.stringValue ?? ''}» → ${e.result ? 'true' : 'false'}`);
        break;
      }

      case 'LoopIteration': {
        pushFrame(i, e, [], `Итерация цикла №${e.iteration ?? 0} (строка ${e.loopLine ?? '—'})`);
        break;
      }

      case 'MethodEnter': {
        callStack.push(e.method ?? 'метод');
        pushFrame(i, e, [], `→ Вызов ${e.method ?? 'метод'}()`);
        break;
      }

      case 'MethodExit': {
        if (callStack.length) callStack.pop();
        pushFrame(i, e, [], `← Выход из ${e.method ?? 'метод'}()`);
        break;
      }

      case 'Return': {
        returnValue = formatVarValue(e);
        pushFrame(i, e, [], `Возврат: ${returnValue}`);
        break;
      }

      case 'ExceptionThrown': {
        pushFrame(i, e, [], `Исключение ${e.exceptionType ?? ''}: ${e.message ?? ''}`);
        break;
      }

      case 'Snapshot': {
        if (e.snapshot) {
          currentArray = e.snapshot.slice();
        }
        pushFrame(i, e, [], `Контрольный снимок ${e.array ?? ''}`);
        break;
      }

      default:
        pushFrame(i, e, [], `${e.type}`);
        break;
    }
  }

  // Если событий нет — добавляем единственный начальный кадр.
  if (frames.length === 0) {
    frames.push({
      index: 0,
      seq: 0,
      event: { seq: 0, type: 'Snapshot', line: 0, depth: 0 },
      line: 0,
      array: currentArray,
      highlights: computeHighlights(currentArray, [], variables, sortedCopy),
      variables: snapshotVars(),
      callStack: [],
      returnValue: null,
      description: 'Начальное состояние',
    });
  }

  return {
    frames,
    arrayName: options.arrayParam,
    arrayLength: currentArray.length,
    truncated: false,
    eventCount: events.length,
  };
}

function computeHighlights(
  array: number[],
  eventHighlights: Highlight[],
  variables: Map<string, VariableFrame>,
  sortedCopy: number[] | null,
): Highlight[] {
  const map = new Map<number, HighlightRole>();

  // Исключённая область по переменным left/right (поиск, бинарный поиск).
  let leftIdx: number | null = null;
  let rightIdx: number | null = null;
  for (const v of variables.values()) {
    const num = parseInt(v.value, 10);
    if (!Number.isFinite(num)) continue;
    if (LEFT_NAMES.test(v.name)) leftIdx = num;
    else if (RIGHT_NAMES.test(v.name)) rightIdx = num;
  }
  if (leftIdx != null && rightIdx != null) {
    const lo = Math.min(leftIdx, rightIdx);
    const hi = Math.max(leftIdx, rightIdx);
    for (let i = 0; i < array.length; i++) {
      if (i < lo || i > hi) map.set(i, 'excluded');
    }
  }

  // Опорный элемент по переменной pivot/pivotIndex.
  for (const v of variables.values()) {
    if (!PIVOT_NAMES.test(v.name)) continue;
    const num = parseInt(v.value, 10);
    if (Number.isFinite(num) && num >= 0 && num < array.length) {
      map.set(num, 'pivot');
    } else {
      // pivot хранит значение — ищем уникальное вхождение.
      const idx = uniqueIndexOf(array, num);
      if (idx != null) map.set(idx, 'pivot');
    }
  }

  // Отсортированная область: элементы уже на финальной позиции.
  if (sortedCopy) {
    for (let i = 0; i < array.length; i++) {
      if (array[i] === sortedCopy[i]) map.set(i, 'sorted');
    }
  }

  // Событийные подсветки имеют приоритет.
  for (const h of eventHighlights) {
    if (h.index >= 0 && h.index < array.length) map.set(h.index, h.role);
  }

  const result: Highlight[] = [];
  map.forEach((role, index) => result.push({ index, role }));
  result.sort((a, b) => a.index - b.index);
  return result;
}

function uniqueIndexOf(array: number[], value: number): number | null {
  let found = -1;
  for (let i = 0; i < array.length; i++) {
    if (array[i] === value) {
      if (found >= 0) return null;
      found = i;
    }
  }
  return found >= 0 ? found : null;
}

function formatVarValue(e: TraceEvent): string {
  if (e.varType === 'int[]' || e.snapshot) {
    const arr = e.snapshot;
    if (arr && arr.length > 16) {
      return `[${arr.slice(0, 16).join(', ')}…] (${arr.length})`;
    }
    return `[${(arr ?? []).join(', ')}]`;
  }
  if (e.value != null) return String(e.value);
  if (e.stringValue != null) return e.stringValue;
  return 'null';
}

function guessType(e: TraceEvent): string {
  if (e.value != null) return 'int';
  if (e.stringValue === 'true' || e.stringValue === 'false') return 'bool';
  if (e.snapshot) return 'int[]';
  return 'string';
}
