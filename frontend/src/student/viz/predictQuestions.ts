// Построение вопросов режима «Предскажи следующий шаг» из ФАКТИЧЕСКОЙ трассы.
//
// Правила:
//  * вопрос строится только по следующему событию трассы, никогда не додумывается;
//  * если событие не даёт однозначного ответа или нельзя собрать варианты,
//    возвращается null — такое событие пропускается;
//  * все варианты ответа и правильный ответ детерминированы (без случайности),
//    чтобы поведение было воспроизводимым.
import type { Frame, TraceModel } from './traceModel';

export type PredictQuestionType = 'compare' | 'variable' | 'line' | 'return';

export type PredictInputKind = 'choice' | 'number';

export interface PredictQuestion {
  type: PredictQuestionType;
  /** Индекс кадра трассы, к которому относится вопрос (следующее событие). */
  targetIndex: number;
  /** Индекс кадра, с которого начинается предсказание. */
  fromIndex: number;
  prompt: string;
  hint: string;
  input: PredictInputKind;
  options: string[];
  /** Правильный ответ в том же формате, что и варианты (для number — число строкой). */
  answer: string;
  explanation: string;
}

/** Сколько событий вперёд смотреть, прежде чем задавать «строчный» вопрос. */
/**
 * Строит вопрос к событию `targetIndex`; `fromIndex` — текущий кадр плеера
 * (нужен для контекста и вариантов-дистракторов). Возвращает null, если
 * достоверный вопрос построить нельзя.
 */
export function buildPredictQuestion(
  model: TraceModel,
  targetIndex: number,
  fromIndex: number,
): PredictQuestion | null {
  const target = model.frames[targetIndex];
  const from = model.frames[fromIndex];
  if (!target || !from) return null;

  switch (target.event.type) {
    case 'Compare':
      return buildCompareQuestion(target, from, targetIndex);
    case 'VariableSet':
      return buildVariableQuestion(target, targetIndex, fromIndex);
    case 'Return':
      return isFinalReturn(model, targetIndex)
        ? buildReturnQuestion(model, target, targetIndex, fromIndex)
        : null;
    case 'Line':
      return buildLineQuestion(model, target, from, targetIndex);
    default:
      return null;
  }
}

// ---------- Сравнение ----------

function buildCompareQuestion(target: Frame, from: Frame, targetIndex: number): PredictQuestion | null {
  const e = target.event;
  if (e.left == null || e.right == null) return null;

  const left = e.left;
  const right = e.right;
  const answer = pairText(left, right);
  const inArray = from.array.includes(left) && from.array.includes(right);
  const prompt = inArray
    ? 'Какие два элемента массива будут сравниваться?'
    : 'Какие два значения будут сравниваться?';

  const pool = numericPool(from);
  const answerKey = pairKey(left, right);
  const candidates = new Map<string, string>();
  const addPair = (a: number, b: number): void => {
    const key = pairKey(a, b);
    if (key === answerKey || candidates.has(key)) return;
    candidates.set(key, pairText(a, b));
  };
  for (let i = 0; i < pool.length; i++) {
    addPair(pool[i], pool[(i + 1) % pool.length]);
  }
  for (const v of pool.slice(0, 6)) {
    addPair(left, v);
    addPair(right, v);
  }

  const options = arrangeOptions(answer, [...candidates.values()], targetIndex);
  if (options.length < 2) return null;

  const line = target.line > 0 ? ` на строке ${target.line}` : '';
  return {
    type: 'compare',
    targetIndex,
    fromIndex: from.index,
    prompt,
    hint: `Следующая операция — сравнение${line}.`,
    input: 'choice',
    options,
    answer,
    explanation: `Сравнивались значения ${left} и ${right}: ${left} ${e.op ?? '?'} ${right} → ${e.result ? 'да' : 'нет'}.`,
  };
}

// ---------- Переменная ----------

function buildVariableQuestion(target: Frame, targetIndex: number, fromIndex: number): PredictQuestion | null {
  const e = target.event;
  const name = e.name?.trim();
  if (!name) return null;

  const lineHint = target.line > 0 ? ` · строка ${target.line}` : '';

  // Целое число: студент вводит значение.
  if (e.value != null) {
    return {
      type: 'variable',
      targetIndex,
      fromIndex,
      prompt: `Какое значение примет переменная ${name}?`,
      hint: `Тип: int${lineHint}.`,
      input: 'number',
      options: [],
      answer: String(e.value),
      explanation: `Переменная ${name} примет значение ${e.value}.`,
    };
  }

  // Логическое значение: выбор true/false.
  const boolText = normalizeBool(e.stringValue);
  if (boolText !== null) {
    const answer = boolText ? 'true' : 'false';
    return {
      type: 'variable',
      targetIndex,
      fromIndex,
      prompt: `Какое значение примет переменная ${name}?`,
      hint: `Тип: bool${lineHint}.`,
      input: 'choice',
      options: targetIndex % 2 === 0 ? ['true', 'false'] : ['false', 'true'],
      answer,
      explanation: `Переменная ${name} примет значение ${answer} (логическое).`,
    };
  }

  // Прочие типы (строки, массивы) намеренно пропускаем: ответ неоднозначен.
  return null;
}

// ---------- Возврат ----------

function isFinalReturn(model: TraceModel, targetIndex: number): boolean {
  for (let i = targetIndex + 1; i < model.frames.length; i++) {
    if (model.frames[i].event.type === 'Return') return false;
  }
  return true;
}

function buildReturnQuestion(
  model: TraceModel,
  target: Frame,
  targetIndex: number,
  fromIndex: number,
): PredictQuestion | null {
  const e = target.event;
  const method = e.method?.trim() || 'метод';
  const lineHint = target.line > 0 ? ` · строка ${target.line}` : '';
  const prompt = `Что вернёт метод ${method}?`;

  if (e.value != null) {
    return {
      type: 'return',
      targetIndex,
      fromIndex,
      prompt,
      hint: `Финальный return${lineHint}.`,
      input: 'number',
      options: [],
      answer: String(e.value),
      explanation: `Метод ${method} вернёт ${e.value}.`,
    };
  }

  const boolText = normalizeBool(e.stringValue);
  if (boolText !== null) {
    const answer = boolText ? 'true' : 'false';
    return {
      type: 'return',
      targetIndex,
      fromIndex,
      prompt,
      hint: `Финальный return${lineHint}.`,
      input: 'choice',
      options: targetIndex % 2 === 0 ? ['true', 'false'] : ['false', 'true'],
      answer,
      explanation: `Метод ${method} вернёт ${answer}.`,
    };
  }

  // Строка / null: варианты собираем из других строковых значений трассы.
  if (e.snapshot) return null;
  const value = e.stringValue?.trim();
  if (!value) return null;
  const candidates = unique(
    model.frames
      .map((f) => f.event.stringValue?.trim())
      .filter((v): v is string => !!v && v !== value && v.length <= 24),
  );
  const options = arrangeOptions(value, candidates, targetIndex);
  if (options.length < 2) return null;
  return {
    type: 'return',
    targetIndex,
    fromIndex,
    prompt,
    hint: `Финальный return${lineHint}.`,
    input: 'choice',
    options,
    answer: value,
    explanation: `Метод ${method} вернёт «${value}».`,
  };
}

// ---------- Строка ----------

function buildLineQuestion(
  model: TraceModel,
  target: Frame,
  from: Frame,
  targetIndex: number,
): PredictQuestion | null {
  const line = target.line;
  if (line <= 0) return null;
  // Не спрашиваем про ту же строку, на которой стоим, — это тривиально.
  if (from.line === line) return null;

  const lineOptions = unique(
    model.frames
      .map((f) => f.line)
      .filter((l) => l > 0 && l !== line),
  )
    .map((l) => l)
    .sort((a, b) => Math.abs(a - line) - Math.abs(b - line) || a - b)
    .slice(0, 3)
    .map(String);

  const options = arrangeOptions(`Строка ${line}`, lineOptions.map((o) => `Строка ${o}`), targetIndex);
  if (options.length < 2) return null;

  return {
    type: 'line',
    targetIndex,
    fromIndex: from.index,
    prompt: 'Какая строка выполнится следующей?',
    hint: from.line > 0 ? `Сейчас выполняется строка ${from.line}.` : 'Определите следующую строку трассы.',
    input: 'choice',
    options,
    answer: `Строка ${line}`,
    explanation: `Следующей выполнится строка ${line}.`,
  };
}

// ---------- Вспомогательные ----------

function numericPool(frame: Frame): number[] {
  const values: number[] = [...frame.array];
  for (const v of frame.variables) {
    const n = parseInt(v.value, 10);
    if (Number.isFinite(n)) values.push(n);
  }
  return unique(values);
}

function pairText(a: number, b: number): string {
  return `${a} и ${b}`;
}

/** Неупорядоченный ключ пары — чтобы «5 и 3» и «3 и 5» не считались разными вариантами. */
function pairKey(a: number, b: number): string {
  return a <= b ? `${a}|${b}` : `${b}|${a}`;
}

function unique<T>(items: T[]): T[] {
  return [...new Set(items)];
}

function normalizeBool(raw: string | null | undefined): boolean | null {
  if (raw == null) return null;
  const v = raw.trim().toLowerCase();
  if (v === 'true') return true;
  if (v === 'false') return false;
  return null;
}

/** Детерминированно расставляет правильный ответ среди вариантов. */
function arrangeOptions(correct: string, distractors: string[], seed: number): string[] {
  const rest = unique(distractors.filter((d) => d !== correct)).slice(0, 3);
  if (!rest.length) return [correct];
  const options = rest.slice();
  const position = ((seed % (options.length + 1)) + options.length + 1) % (options.length + 1);
  options.splice(position, 0, correct);
  return options;
}
