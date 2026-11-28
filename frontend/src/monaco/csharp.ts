// Лёгкий IntelliSense для C#: ключевые слова, типы, сниппеты и методы массивов.
import type * as monacoNs from 'monaco-editor';

const KEYWORDS = [
  'abstract', 'as', 'base', 'bool', 'break', 'byte', 'case', 'catch', 'char', 'checked',
  'class', 'const', 'continue', 'decimal', 'default', 'delegate', 'do', 'double', 'else',
  'enum', 'event', 'explicit', 'extern', 'false', 'finally', 'fixed', 'float', 'for',
  'foreach', 'goto', 'if', 'implicit', 'in', 'int', 'interface', 'internal', 'is', 'lock',
  'long', 'namespace', 'new', 'null', 'object', 'operator', 'out', 'override', 'params',
  'private', 'protected', 'public', 'readonly', 'ref', 'return', 'sbyte', 'sealed', 'short',
  'sizeof', 'stackalloc', 'static', 'string', 'struct', 'switch', 'this', 'throw', 'true',
  'try', 'typeof', 'uint', 'ulong', 'unchecked', 'unsafe', 'ushort', 'using', 'virtual',
  'void', 'volatile', 'while', 'var', 'record',
];

const TYPES = ['int', 'long', 'float', 'double', 'decimal', 'bool', 'string', 'char', 'void', 'object', 'byte', 'short'];

interface ItemDef {
  label: string;
  kind: monacoNs.languages.CompletionItemKind;
  insertText: string;
  detail?: string;
  documentation?: string;
  snippet?: boolean;
}

export function registerCSharpLanguage(monaco: typeof monacoNs): void {
  // Monaco включает базовую подсветку C# через basic-languages (см. monaco.ts).
  // Дополняем её автодополнением.
  monaco.languages.registerCompletionItemProvider('csharp', {
    triggerCharacters: ['.', ' '],
    provideCompletionItems(model, position) {
      const word = model.getWordUntilPosition(position);
      const range: monacoNs.IRange = {
        startLineNumber: position.lineNumber,
        endLineNumber: position.lineNumber,
        startColumn: word.startColumn,
        endColumn: word.endColumn,
      };

      const lineText = model.getLineContent(position.lineNumber);
      const textBefore = lineText.slice(0, position.column - 1);

      const suggestions: monacoNs.languages.CompletionItem[] = [];

      // Методы и свойства массива / списка после точки.
      if (/\.\s*[\w]*$/.test(textBefore)) {
        for (const m of ARRAY_MEMBERS) {
          suggestions.push(toItem(monaco, m, range));
        }
      }

      for (const kw of KEYWORDS) {
        suggestions.push({
          label: kw,
          kind: monaco.languages.CompletionItemKind.Keyword,
          insertText: kw,
          range,
        });
      }
      for (const t of TYPES) {
        suggestions.push({
          label: t,
          kind: monaco.languages.CompletionItemKind.TypeParameter,
          insertText: t,
          detail: 'Тип',
          range,
        });
      }

      for (const s of SNIPPETS) {
        suggestions.push(toItem(monaco, s, range));
      }

      return { suggestions };
    },
  });
}

function toItem(
  monaco: typeof monacoNs,
  def: ItemDef,
  range: monacoNs.IRange,
): monacoNs.languages.CompletionItem {
  const item: monacoNs.languages.CompletionItem = {
    label: def.label,
    kind: def.kind,
    insertText: def.insertText,
    detail: def.detail,
    documentation: def.documentation,
    range,
  };
  if (def.snippet) {
    item.insertTextRules = monaco.languages.CompletionItemInsertTextRule.InsertAsSnippet;
  }
  return item;
}

const ARRAY_MEMBERS: ItemDef[] = [
  {
    label: 'Length',
    kind: 5 as monacoNs.languages.CompletionItemKind, // Property
    insertText: 'Length',
    detail: 'int Length',
    documentation: 'Количество элементов массива.',
  },
  {
    label: 'Sort',
    kind: 1 as monacoNs.languages.CompletionItemKind, // Method
    insertText: 'Array.Sort(${1:array});',
    detail: 'Сортировка массива',
    documentation: 'Статический метод сортировки. В учебных задачах реализуйте алгоритм самостоятельно.',
  },
];

const SNIPPETS: ItemDef[] = [
  {
    label: 'for',
    kind: 8 as monacoNs.languages.CompletionItemKind, // Snippet
    insertText: 'for (int ${1:i} = 0; ${1:i} < ${2:n}; ${1:i}++)\n{\n\t$0\n}',
    detail: 'Цикл for',
    documentation: 'Цикл с индексацией.',
    snippet: true,
  },
  {
    label: 'foreach',
    kind: 8 as monacoNs.languages.CompletionItemKind,
    insertText: 'foreach (var ${1:item} in ${2:collection})\n{\n\t$0\n}',
    detail: 'Цикл foreach',
    documentation: 'Перебор коллекции.',
    snippet: true,
  },
  {
    label: 'if',
    kind: 8 as monacoNs.languages.CompletionItemKind,
    insertText: 'if (${1:condition})\n{\n\t$0\n}',
    detail: 'Условие if',
    documentation: 'Условная конструкция.',
    snippet: true,
  },
  {
    label: 'ifelse',
    kind: 8 as monacoNs.languages.CompletionItemKind,
    insertText: 'if (${1:condition})\n{\n\t$0\n}\nelse\n{\n\t\n}',
    detail: 'Условие if/else',
    documentation: 'Условная конструкция с альтернативой.',
    snippet: true,
  },
  {
    label: 'while',
    kind: 8 as monacoNs.languages.CompletionItemKind,
    insertText: 'while (${1:condition})\n{\n\t$0\n}',
    detail: 'Цикл while',
    documentation: 'Цикл с предусловием.',
    snippet: true,
  },
  {
    label: 'return',
    kind: 8 as monacoNs.languages.CompletionItemKind,
    insertText: 'return ${1:value};',
    detail: 'Возврат значения',
    documentation: 'Возврат значения из метода.',
    snippet: true,
  },
  {
    label: 'temp',
    kind: 8 as monacoNs.languages.CompletionItemKind,
    insertText: 'int temp = ${1:a};\n${1:a} = ${2:b};\n${2:b} = temp;',
    detail: 'Обмен через temp',
    documentation: 'Классический обмен двух значений через временную переменную.',
    snippet: true,
  },
];
