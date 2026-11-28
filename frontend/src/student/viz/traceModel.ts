// Реконструкция состояния исполнения из журнала трассировки.
// Начальный массив берётся из входных данных, далее применяются дельты
// (ArrayWrite, Swap) и контрольные снимки (Snapshot). Поддерживается перемотка:
// все кадры предвычисляются один раз.
//
// Важные принципы:
//  * визуализируется только ОСНОВНОЙ массив (по имени arrayParam и его псевдонимам,
//    которые подтверждаются совпадающим контрольным снимком);
//  * роли (чтение/запись/сравнение/опорный/вне диапазона/на финальной позиции)
//    выводятся ТОЛЬКО из фактических событий трассы, без домысливания;
//  * указатели left/mid/right показываются лишь для задач поиска и только если
//    обе границы (и mid при наличии) достоверно известны из переменных трассы;
//  * локальные переменные привязаны к своему кадру стека (важно для рекурсии).
import type { TraceEvent } from '../../api/types';

export type HighlightRole = 'read' | 'write' | 'compare' | 'pivot' | 'sorted' | 'excluded';

export interface Highlight {
  index: number;
  role: HighlightRole;
}

export interface Pointer {
  name: string;
  index: number;
  role: 'left' | 'mid' | 'right';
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
  /** Устойчивые идентификаторы элементов — нужны для плавных анимаций обмена. */
  ids: number[];
  highlights: Highlight[];
  pointers: Pointer[];
  variables: VariableFrame[];
  callStack: string[];
  returnValue: string | null;
  description: string;
  eventLabel: string;
}

export interface CallTreeNode {
  id: number;
  method: string;
  depth: number;
  parentId: number | null;
  startFrame: number;
  endFrame: number | null;
  line: number;
}

export interface TraceModelOptions {
  arrayParam: string;
  mode: 'bars' | 'cells';
  /** Для задач сортировки включаем роль «на финальной позиции». */
  showSorted: boolean;
  /** Для задач поиска включаем диапазон поиска и указатели. */
  isSearch: boolean;
}

export interface TraceModel {
  frames: Frame[];
  arrayName: string;
  arrayLength: number;
  truncated: boolean;
  eventCount: number;
  callTree: CallTreeNode[];
  maxDepth: number;
  hasRecursion: boolean;
}

/** Ограничение количества кадров, чтобы огромная трасса не «съела» браузер. */
const MAX_FRAMES = 6000;

// Переменные, по именам которых определяем границы поиска, середину и опорный элемент.
const LEFT_NAMES = /^(left|lo|low|start|begin|l|leftindex|leftidx)$/i;
const RIGHT_NAMES = /^(right|hi|high|end|r|rightindex|rightidx)$/i;
const MID_NAMES = /^(mid|middle|midindex|mididx|m)$/i;
const PIVOT_INDEX_NAMES = /^(pivot|piv|pivotindex|pivotidx|pi|p)$/i;

export function buildTraceModel(
  events: TraceEvent[],
  initialArray: number[],
  options: TraceModelOptions,
): TraceModel {
  const sortedCopy = options.showSorted ? [...initialArray].sort((a, b) => a - b) : null;

  let currentArray = initialArray.slice();
  let currentIds = initialArray.map((_, i) => i);
  let nextId = initialArray.length;

  // Имена, подтверждённые как тот же основной массив (псевдонимы параметра).
  const aliasNames = new Set<string>();
  if (options.arrayParam) aliasNames.add(options.arrayParam);

  // Переменные, сгруппированные по глубине стека.
  const varsByDepth = new Map<number, Map<string, VariableFrame>>();
  const callStack: string[] = [];
  const callStackIds: number[] = [];
  const callTree: CallTreeNode[] = [];
  let currentDepth = 0;
  let returnValue: string | null = null;
  let line = 0;
  let truncated = false;

  const frames: Frame[] = [];

  const depthVars = (depth: number): Map<string, VariableFrame> => {
    let m = varsByDepth.get(depth);
    if (!m) {
      m = new Map();
      varsByDepth.set(depth, m);
    }
    return m;
  };

  const snapshotVars = (depth: number): VariableFrame[] => [...depthVars(depth).values()];

  const recentReads: { index: number; value: number }[] = [];

  const pushFrame = (
    event: TraceEvent,
    eventHighlights: Highlight[],
    description: string,
    eventLabel: string,
    depth: number,
  ): void => {
    if (frames.length >= MAX_FRAMES) {
      truncated = true;
      return;
    }
    const pointerInfo = options.isSearch ? computePointers(depthVars(depth), currentArray.length) : { pointers: [], excluded: [] };
    const merged = computeHighlights(currentArray, eventHighlights, pointerInfo.excluded, varsByDepth.get(depth) ?? new Map(), sortedCopy);
    frames.push({
      index: frames.length,
      seq: event.seq,
      event,
      line: event.line || line,
      array: currentArray,
      ids: currentIds,
      highlights: merged,
      pointers: pointerInfo.pointers,
      variables: snapshotVars(depth),
      callStack: callStack.slice(),
      returnValue,
      description,
      eventLabel,
    });
  };

  for (let i = 0; i < events.length; i++) {
    if (frames.length >= MAX_FRAMES) {
      truncated = true;
      break;
    }
    const e = events[i];
    line = e.line || line;
    const depth = e.depth > 0 ? e.depth : currentDepth;

    switch (e.type) {
      case 'Line':
        pushFrame(e, [], `Строка ${e.line}`, 'строка', depth);
        break;

      case 'ArrayRead': {
        const idx = e.index ?? 0;
        const known = isPrimaryArray(e, aliasNames);
        const value = known && idx >= 0 && idx < currentArray.length ? currentArray[idx] : (e.value ?? null);
        if (known) {
          recentReads.push({ index: idx, value: value ?? 0 });
          if (recentReads.length > 8) recentReads.shift();
        }
        const hl: Highlight[] = known && idx >= 0 && idx < currentArray.length ? [{ index: idx, role: 'read' }] : [];
        pushFrame(e, hl, `Чтение ${e.array ?? 'array'}[${idx}] → ${value ?? '—'}`, 'чтение', depth);
        break;
      }

      case 'ArrayWrite': {
        const idx = e.index ?? 0;
        const known = isPrimaryArray(e, aliasNames);
        if (known && idx >= 0 && idx < currentArray.length) {
          currentArray = currentArray.slice();
          currentArray[idx] = e.newValue ?? 0;
        }
        const hl: Highlight[] = known && idx >= 0 && idx < currentArray.length ? [{ index: idx, role: 'write' }] : [];
        pushFrame(e, hl, `Запись ${e.array ?? 'array'}[${idx}] = ${e.newValue ?? '—'} (было ${e.oldValue ?? '—'})`, 'запись', depth);
        break;
      }

      case 'Swap': {
        const a = e.indexA ?? 0;
        const b = e.indexB ?? 0;
        const known = isPrimaryArray(e, aliasNames);
        if (known) {
          currentArray = currentArray.slice();
          currentIds = currentIds.slice();
          if (a >= 0 && a < currentArray.length && b >= 0 && b < currentArray.length) {
            const tmp = currentArray[a];
            currentArray[a] = currentArray[b];
            currentArray[b] = tmp;
            const tmpId = currentIds[a];
            currentIds[a] = currentIds[b];
            currentIds[b] = tmpId;
          }
        }
        const hl: Highlight[] =
          known && a >= 0 && a < currentArray.length && b >= 0 && b < currentArray.length
            ? [{ index: a, role: 'write' }, { index: b, role: 'write' }]
            : [];
        pushFrame(e, hl, `Обмен ${e.array ?? 'array'}[${a}] ↔ ${e.array ?? 'array'}[${b}]: ${e.valueA ?? '—'} ↔ ${e.valueB ?? '—'}`, 'обмен', depth);
        break;
      }

      case 'Compare': {
        const hl: Highlight[] = [];
        const matched = new Set<number>();
        for (const r of recentReads) {
          if (r.value === e.left || r.value === e.right) {
            if (!matched.has(r.index)) {
              matched.add(r.index);
              hl.push({ index: r.index, role: 'compare' });
            }
          }
        }
        recentReads.length = 0;
        const op = e.op ?? '?';
        pushFrame(e, hl, `Сравнение: ${e.left ?? '—'} ${op} ${e.right ?? '—'} → ${e.result ? 'да' : 'нет'}`, 'сравнение', depth);
        break;
      }

      case 'VariableSet': {
        const name = e.name ?? 'var';
        const value = formatVarValue(e);
        const type = e.varType || guessType(e);
        depthVars(depth).set(name, { name, type, value });
        pushFrame(e, [], `${type} ${name} = ${value}`, 'переменная', depth);
        break;
      }

      case 'Branch':
        pushFrame(e, [], `Условие «${e.stringValue ?? ''}» → ${e.result ? 'да' : 'нет'}`, 'ветвление', depth);
        break;

      case 'LoopIteration':
        pushFrame(e, [], `Итерация ${e.iteration ?? 0} (начало цикла, строка ${e.loopLine ?? '—'})`, 'цикл', depth);
        break;

      case 'MethodEnter': {
        currentDepth = depth;
        callStack.push(e.method ?? 'метод');
        const node: CallTreeNode = {
          id: callTree.length,
          method: e.method ?? 'метод',
          depth,
          parentId: callStackIds.length ? callStackIds[callStackIds.length - 1] : null,
          startFrame: frames.length,
          endFrame: null,
          line: e.line,
        };
        callTree.push(node);
        callStackIds.push(node.id);
        pushFrame(e, [], `→ Вызов ${e.method ?? 'метод'}()`, 'вызов', depth);
        continue;
      }

      case 'MethodExit': {
        if (callStack.length) callStack.pop();
        if (callStackIds.length) {
          const nodeId = callStackIds.pop()!;
          callTree[nodeId].endFrame = frames.length;
        }
        pushFrame(e, [], `← Выход из ${e.method ?? 'метод'}()`, 'выход', depth);
        deleteDepthVars(varsByDepth, depth);
        currentDepth = Math.max(1, depth - 1);
        continue;
      }

      case 'Return': {
        returnValue = formatVarValue(e);
        pushFrame(e, [], `Возврат значения: ${returnValue}`, 'возврат', depth);
        break;
      }

      case 'ExceptionThrown':
        pushFrame(e, [], `Исключение ${e.exceptionType ?? ''}: ${e.message ?? ''}`, 'исключение', depth);
        break;

      case 'Snapshot': {
        const matchesName = !!e.array && aliasNames.has(e.array!);
        const sameContent = !!e.snapshot && sameValues(e.snapshot!, currentArray);
        if (e.snapshot && (matchesName || sameContent)) {
          if (e.array && !aliasNames.has(e.array)) aliasNames.add(e.array);
          const newValues = e.snapshot!.slice();
          const reconciled = reconcileIds(currentArray, currentIds, newValues, nextId);
          currentIds = reconciled.ids;
          nextId = reconciled.nextId;
          currentArray = newValues;
          pushFrame(e, [], `Контрольный снимок массива: [${shortArray(currentArray)}]`, 'снимок', depth);
        } else {
          pushFrame(e, [], `Контрольный снимок вспомогательного массива ${e.array ?? ''} (не влияет на визуализацию)`, 'снимок', depth);
        }
        break;
      }

      default:
        pushFrame(e, [], `${e.type}`, String(e.type), depth);
        break;
    }
  }

  // Если событий нет — добавляем единственный начальный кадр.
  if (frames.length === 0) {
    const depth = 1;
    frames.push({
      index: 0,
      seq: 0,
      event: { seq: 0, type: 'Snapshot', line: 0, depth: 0 },
      line: 0,
      array: currentArray,
      ids: currentIds,
      highlights: computeHighlights(currentArray, [], [], depthVars(depth), sortedCopy),
      pointers: [],
      variables: snapshotVars(depth),
      callStack: [],
      returnValue: null,
      description: 'Начальное состояние массива',
      eventLabel: 'старт',
    });
  }

  const maxDepth = callTree.reduce((m, n) => Math.max(m, n.depth), 0);
  return {
    frames,
    arrayName: options.arrayParam || 'array',
    arrayLength: currentArray.length,
    truncated: truncated || (events.length > MAX_FRAMES),
    eventCount: events.length,
    callTree,
    maxDepth,
    hasRecursion: callTree.some((n) => n.depth >= 2),
  };
}

// ---------- Роли и указатели ----------

function computePointers(
  vars: Map<string, VariableFrame>,
  arrayLength: number,
): { pointers: Pointer[]; excluded: number[] } {
  let left: number | null = null;
  let right: number | null = null;
  let mid: number | null = null;

  for (const v of vars.values()) {
    const num = parseInt(v.value, 10);
    if (!Number.isFinite(num)) continue;
    if (LEFT_NAMES.test(v.name)) left = num;
    else if (RIGHT_NAMES.test(v.name)) right = num;
    else if (MID_NAMES.test(v.name)) mid = num;
  }

  const valid = (idx: number | null): idx is number => idx != null && idx >= 0 && idx < arrayLength;

  // Границы поиска показываем только когда достоверно известны обе границы.
  if (!valid(left) || !valid(right)) {
    return { pointers: [], excluded: [] };
  }

  const lo = Math.min(left, right);
  const hi = Math.max(left, right);
  const excluded: number[] = [];
  for (let i = 0; i < arrayLength; i++) {
    if (i < lo || i > hi) excluded.push(i);
  }

  const pointers: Pointer[] = [
    { name: 'left', index: left, role: 'left' },
    { name: 'right', index: right, role: 'right' },
  ];
  if (valid(mid)) pointers.push({ name: 'mid', index: mid, role: 'mid' });
  pointers.sort((a, b) => a.index - b.index);
  return { pointers, excluded };
}

function computeHighlights(
  array: number[],
  eventHighlights: Highlight[],
  excluded: number[],
  vars: Map<string, VariableFrame>,
  sortedCopy: number[] | null,
): Highlight[] {
  const map = new Map<number, HighlightRole>();

  // Элементы вне текущего диапазона поиска.
  for (const i of excluded) if (i >= 0 && i < array.length) map.set(i, 'excluded');

  // Опорный элемент: только если переменная однозначно задаёт индекс.
  for (const v of vars.values()) {
    if (!PIVOT_INDEX_NAMES.test(v.name)) continue;
    const num = parseInt(v.value, 10);
    if (!Number.isFinite(num)) continue;
    if (num >= 0 && num < array.length) {
      // Имена с index/idx или значение, равное индексу, — надёжный указатель позиции.
      const nameLooksIndex = /(index|idx)$/i.test(v.name);
      const matchesIndexPosition = array[num] === num;
      if (nameLooksIndex || matchesIndexPosition || v.name.toLowerCase() !== 'pivot') {
        map.set(num, 'pivot');
      }
    }
  }

  // Элементы, уже стоящие на своей финальной позиции (значение совпадает
  // с отсортированной копией на той же позиции). Это проверяемое свойство
  // текущего состояния, а не догадка об алгоритме.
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

// ---------- Вспомогательные ----------

function isPrimaryArray(e: TraceEvent, aliasNames: Set<string>): boolean {
  // События без имени массива не отбрасываем; для именованных массивов
  // принимаем только основной массив и подтверждённые снимком псевдонимы.
  if (!e.array) return true;
  return aliasNames.has(e.array);
}

function sameValues(a: number[], b: number[]): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
}

/** Подбирает идентификаторы элементов при контрольном снимке (для плавных анимаций). */
function reconcileIds(
  oldValues: number[],
  oldIds: number[],
  newValues: number[],
  nextId: number,
): { ids: number[]; nextId: number } {
  const buckets = new Map<number, number[]>();
  for (let i = 0; i < oldValues.length; i++) {
    const list = buckets.get(oldValues[i]);
    if (list) list.push(oldIds[i]);
    else buckets.set(oldValues[i], [oldIds[i]]);
  }
  let next = nextId;
  const ids = newValues.map((v) => {
    const list = buckets.get(v);
    if (list && list.length) return list.shift()!;
    return next++;
  });
  return { ids, nextId: next };
}

function deleteDepthVars(varsByDepth: Map<number, Map<string, VariableFrame>>, depth: number): void {
  varsByDepth.delete(depth);
}

function shortArray(array: number[]): string {
  if (array.length > 12) return array.slice(0, 12).join(', ') + '…';
  return array.join(', ');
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
