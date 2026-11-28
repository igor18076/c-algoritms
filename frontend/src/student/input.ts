// Генерация и редактирование входных данных (JSON-массив аргументов метода).
import type { ProblemView } from '../api/types';

export function defaultInputJson(problem: ProblemView): string {
  if (problem.publicTests.length) {
    return problem.publicTests[0].input;
  }
  const args = problem.parameters.map((p) => defaultArg(p.type));
  return JSON.stringify(args);
}

function defaultArg(type: string): unknown {
  switch (type) {
    case 'int':
      return 0;
    case 'int[]':
      return [5, 3, 8, 1, 9, 2];
    case 'bool':
      return false;
    case 'string':
      return '';
    default:
      return null;
  }
}

export function randomArrayInput(problem: ProblemView, currentInputJson: string, size = 10): string {
  let args: unknown[];
  try {
    args = JSON.parse(currentInputJson);
    if (!Array.isArray(args)) args = [];
  } catch {
    args = [];
  }

  let lastArray: number[] | null = null;
  const result: unknown[] = problem.parameters.map((p, i) => {
    if (p.type === 'int[]') {
      const arr: number[] = [];
      for (let k = 0; k < size; k++) arr.push(Math.floor(Math.random() * 100));
      lastArray = arr;
      return arr;
    }
    if (p.type === 'int' && args[i] === undefined) {
      // Целевой параметр — случайное значение из сгенерированного массива.
      return lastArray && lastArray.length
        ? lastArray[Math.floor(Math.random() * lastArray.length)]
        : 0;
    }
    return args[i] ?? defaultArg(p.type);
  });

  return JSON.stringify(result);
}

// Извлекает первый int[] из JSON-аргументов (для инициализации визуализации).
export function extractInitialArray(inputJson: string, arrayParam: string): number[] | null {
  try {
    const args = JSON.parse(inputJson);
    if (!Array.isArray(args)) return null;
    // Если известен параметр-массив, пытаемся найти его по позиции невозможно — берём первый массив.
    for (const a of args) {
      if (Array.isArray(a) && a.every((x) => typeof x === 'number')) return a as number[];
    }
    return null;
  } catch {
    return null;
  }
}
