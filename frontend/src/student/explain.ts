// Понятные объяснения ошибок компиляции и выполнения.
// Технический текст всегда сохраняется, но рядом показывается
// человеческое «что случилось / почему / как исправить».
import type { CompileDiagnostic, ExecutionResult, ExecutionStatus } from '../api/types';

export interface Explanation {
  title: string;
  what: string;
  how: string[];
  tech?: string;
}

const COMPILE_HINTS: { test: RegExp; title: string; what: string; how: string[] }[] = [
  {
    test: /преобразовать тип|неявн|CS0029|cannot implicitly convert/i,
    title: 'Несовпадение типов',
    what: 'В условии или присваивании используется значение не того типа, который ожидается.',
    how: [
      'Сравнение в if должно давать true/false: используйте ==, !=, <, >, а не одиночное = (это присваивание).',
      'Проверьте, что слева и справа от оператора сравнения значения одного типа (int с int).',
    ],
  },
  {
    test: /CS1002|; expected|ожидалась.*;/i,
    title: 'Пропущена точка с запятой',
    what: 'Компилятор ожидал символ «;» в конце инструкции.',
    how: ['Добавьте «;» в конце строки, на которую указывает ошибка.', 'Проверьте предыдущую строку — часто забывают «;» именно там.'],
  },
  {
    test: /CS1513|\}|ожидалась.*}/i,
    title: 'Не хватает закрывающей скобки',
    what: 'Нарушена парность фигурных скобок { } — блок не закрыт.',
    how: ['Проверьте, что каждый открытый блок { закрыт }', 'Используйте автоформатирование редактора, чтобы увидеть вложенность.'],
  },
  {
    test: /CS0103|не существует в текущем контексте|does not exist/i,
    title: 'Неизвестное имя',
    what: 'Используется переменная или метод, которые не объявлены либо недоступны.',
    how: ['Проверьте написание имени (регистр букв важен).', 'Объявите переменную до первого использования.'],
  },
  {
    test: /CS0165|неприсвоенн|unassigned/i,
    title: 'Переменная не инициализирована',
    what: 'Переменная используется до того, как ей присвоено значение.',
    how: ['Присвойте переменной начальное значение при объявлении, например int result = -1;'],
  },
  {
    test: /CS7036|аргумент|argument/i,
    title: 'Неверные аргументы вызова',
    what: 'Метод вызывается с неправильным количеством или типами аргументов.',
    how: ['Сверьте вызов со сигнатурой метода в условии задачи.', 'Проверьте порядок аргументов.'],
  },
  {
    test: /CS0019|оператор.*не может быть применён|cannot be applied/i,
    title: 'Операция неприменима к этим типам',
    what: 'Оператор используется со значениями неподходящего типа.',
    how: ['Проверьте типы операндов: например, нельзя сравнивать int и bool.', 'Для сравнения используйте ==, для присваивания = .'],
  },
  {
    test: /CS0136|CS0128|уже определена|already defined/i,
    title: 'Повторное объявление переменной',
    what: 'Переменная с таким именем уже объявлена в этой области видимости.',
    how: ['Переименуйте переменную или используйте уже существующую.'],
  },
];

const RUNTIME_HINTS: Record<string, { title: string; what: string; how: string[] }> = {
  IndexOutOfRangeException: {
    title: 'Выход за границы массива',
    what: 'Код обратился к элементу с индексом, которого не существует (меньше 0 или больше длины массива).',
    how: [
      'Проверьте условие цикла: для массива длины n допустимы индексы от 0 до n-1.',
      'Частая ошибка — i <= array.Length вместо i < array.Length.',
      'Для пустого массива цикл вообще не должен выполняться.',
    ],
  },
  NullReferenceException: {
    title: 'Обращение к null',
    what: 'Код пытается использовать ссылку, которая равна null.',
    how: ['Проверьте, что массив и вспомогательные объекты созданы до использования.', 'Убедитесь, что входные данные содержат нужные аргументы.'],
  },
  DivideByZeroException: {
    title: 'Деление на ноль',
    what: 'В выражении делитель оказался равен нулю.',
    how: ['Проверьте формулу вычисления середины и длины.', 'Убедитесь, что длина массива не нулевая перед делением.'],
  },
  OverflowException: {
    title: 'Переполнение числа',
    what: 'Результат вычисления не помещается в тип int.',
    how: ['Проверьте формулу: возможно, промежуточное значение слишком велико.', 'Избегайте сложения больших чисел без необходимости.'],
  },
  ArgumentOutOfRangeException: {
    title: 'Недопустимый аргумент',
    what: 'В метод передан аргумент вне допустимого диапазона.',
    how: ['Проверьте входные данные и границы циклов.', 'Обратите внимание на отрицательные индексы.'],
  },
  InvalidOperationException: {
    title: 'Недопустимая операция',
    what: 'Операция невозможна в текущем состоянии данных.',
    how: ['Проверьте порядок действий и предусловия задачи.'],
  },
  ExecutionAbortedException: {
    title: 'Исполнение прервано',
    what: 'Код выполнялся слишком долго или израсходовал слишком много памяти.',
    how: ['Проверьте, что цикл завершается и счётчик меняется на каждой итерации.', 'Оцените сложность алгоритма и уберите лишние вложенные циклы.'],
  },
};

export function explainCompileDiagnostic(diag: CompileDiagnostic): Explanation {
  const message = diag.message || '';
  const hint = COMPILE_HINTS.find((h) => h.test.test(message));
  if (hint) {
    return {
      title: hint.title,
      what: hint.what,
      how: hint.how,
      tech: `строка ${diag.line || 1}, столбец ${diag.column || 1}${diag.code ? ` · ${diag.code}` : ''}: ${message}`,
    };
  }
  return {
    title: 'Ошибка компиляции',
    what: 'Компилятор C# не смог собрать программу. Исправьте место, отмеченное в редакторе, и попробуйте снова.',
    how: ['Перейдите к строке с ошибкой по ссылке ниже.', 'Проверьте синтаксис и типы рядом с указанной позицией.'],
    tech: `строка ${diag.line || 1}, столбец ${diag.column || 1}${diag.code ? ` · ${diag.code}` : ''}: ${message}`,
  };
}

export function explainRunFailure(res: ExecutionResult): Explanation | null {
  if (res.status === 'CompilationError') {
    const parsed = parseLineFromMessage(res.statusMessage);
    const hint = COMPILE_HINTS.find((h) => h.test.test(res.statusMessage || ''));
    return {
      title: hint?.title ?? 'Код не скомпилировался',
      what: hint?.what ?? 'Компилятор нашёл синтаксическую ошибку или ошибку типов. Код не был запущен.',
      how: hint?.how ?? ['Исправьте место, отмеченное в редакторе.', 'Нажмите «✔ Проверить», чтобы получить полный список ошибок.'],
      tech: res.statusMessage || (parsed.line ? `строка ${parsed.line}` : undefined),
    };
  }

  if (res.status === 'RuntimeError' || res.status === 'MemoryLimitExceeded') {
    const type = res.exceptionType ?? '';
    const info = RUNTIME_HINTS[type];
    if (info) {
      return {
        title: info.title,
        what: info.what,
        how: info.how,
        tech: [type, res.exceptionMessage].filter(Boolean).join(': ') || res.statusMessage,
      };
    }
    return {
      title: 'Ошибка во время выполнения',
      what: 'Программа завершилась с ошибкой ещё до возврата результата.',
      how: ['Проверьте индексы, пустые массивы и условия циклов.', 'Нажмите «🎬 Визуализировать», чтобы увидеть, на каком шаге произошёл сбой.'],
      tech: [type, res.exceptionMessage ?? res.statusMessage].filter(Boolean).join(': '),
    };
  }

  if (res.status === 'TimeLimitExceeded') {
    return {
      title: 'Превышено время выполнения',
      what: 'Решение выполняется слишком долго для проверяемых данных.',
      how: ['Убедитесь, что цикл гарантированно завершается.', 'Оцените сложность: возможно, нужен более эффективный алгоритм.', 'Для поиска используйте подходящий алгоритм из условия.'],
      tech: res.statusMessage,
    };
  }

  if (res.status === 'ConstraintViolation') {
    return {
      title: 'Нарушены ограничения задания',
      what: 'В решении использованы конструкции или методы, запрещённые в этой задаче.',
      how: ['Прочитайте раздел «Ограничения» в условии.', 'Реализуйте алгоритм самостоятельно, без готовых методов.'],
      tech: res.statusMessage,
    };
  }

  if (res.status === 'WrongAnswer') {
    return {
      title: 'Неверный ответ',
      what: 'Программа выполнилась, но вернула значение, отличное от ожидаемого.',
      how: ['Сравните полученное значение с ожидаемым на вкладке «Тесты».', 'Проверьте граничные случаи: пустой массив, дубликаты, отрицательные числа.'],
      tech: res.statusMessage,
    };
  }

  if (res.status === 'InternalError') {
    return {
      title: 'Внутренняя ошибка сервера',
      what: 'Не удалось выполнить код из-за сбоя на стороне сервера. Само решение, скорее всего, ни при чём.',
      how: ['Попробуйте запустить ещё раз.', 'Если ошибка повторяется — сообщите преподавателю и приложите время попытки.'],
      tech: res.statusMessage,
    };
  }

  return null;
}

export const STATUS_EXPLANATION: Partial<Record<ExecutionStatus, string>> = {
  Accepted: 'Код компилируется и выполняет задачу без ошибок.',
  WrongAnswer: 'Код работает, но ответ не совпадает с ожидаемым. Разверните упавший тест, чтобы увидеть разницу.',
  CompilationError: 'Код не скомпилировался — программа не запускалась. Ошибку нужно исправить в редакторе.',
  RuntimeError: 'Во время выполнения произошло исключение. Строка с ошибкой подсвечена в редакторе.',
  TimeLimitExceeded: 'Решение не уложилось в лимит времени. Обычно это признак слишком медленного алгоритма.',
  MemoryLimitExceeded: 'Решение израсходовало слишком много памяти. Проверьте, не создаются ли огромные вспомогательные массивы.',
  ConstraintViolation: 'Использованы запрещённые методы или конструкции — проверьте ограничения задачи.',
  InternalError: 'Внутренняя ошибка сервера. Попробуйте запустить ещё раз; если повторяется — сообщите преподавателю.',
};

export function parseLineFromMessage(message: string): { line: number | null; text: string } {
  const match = /строк[ае]\s+(\d+)\s*[:,-]\s*(.*)/i.exec(message || '');
  if (match) return { line: Number(match[1]), text: match[2] || '' };
  return { line: null, text: message || '' };
}

/**
 * Компилятор сообщает номера строк уже обёрнутого/инструментированного кода,
 * поэтому для части ошибок номер может «съезжать». Для самых частых ошибок
 * (присваивание вместо сравнения) уточняем строку по тексту исходника.
 */
export function suggestDiagnosticLine(code: string, diag: CompileDiagnostic): number | null {
  const message = diag.message || '';
  const isTypeMismatch = /CS0029|CS0019|преобразовать тип|неявн|cannot implicitly convert/i.test(message);
  if (!isTypeMismatch) return null;
  const lines = code.split('\n');
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (!/\b(if|while)\s*\(/.test(line)) continue;
    // Ищем одиночный «=» внутри условия (присваивание вместо сравнения).
    if (/(^|[^=!<>])=([^=]|$)/.test(line)) return i + 1;
  }
  return null;
}

/** Возвращает диагностики с уточнёнными (где это надёжно) номерами строк. */
export function adjustDiagnosticLines(diags: CompileDiagnostic[], code: string): CompileDiagnostic[] {
  return diags.map((d) => {
    const line = suggestDiagnosticLine(code, d);
    return line && line !== d.line ? { ...d, line } : d;
  });
}

/** Сравнение фактического и ожидаемого результата для открытых тестов. */
export function compareJsonValues(expected: string | null | undefined, actual: string | null | undefined): boolean | null {
  if (expected == null || actual == null) return null;
  try {
    return JSON.stringify(JSON.parse(expected)) === JSON.stringify(JSON.parse(actual));
  } catch {
    return expected.trim() === actual.trim();
  }
}
