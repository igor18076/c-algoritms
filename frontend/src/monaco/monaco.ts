// Настройка Monaco Editor (ESM) с ручным подключением воркеров через `?worker`.
import * as monaco from 'monaco-editor';
import editorWorker from 'monaco-editor/esm/vs/editor/editor.worker?worker';
import tsWorker from 'monaco-editor/esm/vs/language/typescript/ts.worker?worker';
import { registerCSharpLanguage } from './csharp';

let initialized = false;

// Monaco сам декларирует глобальный `MonacoEnvironment` (см. editor.api.d.ts),
// поэтому объявление глобальной переменной здесь не требуется.

export function initMonaco(): typeof monaco {
  if (initialized) return monaco;

  self.MonacoEnvironment = {
    getWorker(_workerId: string, label: string): Worker {
      if (label === 'typescript' || label === 'javascript') {
        return new tsWorker();
      }
      return new editorWorker();
    },
  };

  registerCSharpLanguage(monaco);
  initialized = true;
  return monaco;
}

export type CsEditor = monaco.editor.IStandaloneCodeEditor;

export function createCsEditor(container: HTMLElement, initialValue: string): CsEditor {
  const mon = initMonaco();
  const model = mon.editor.createModel(initialValue, 'csharp', mon.Uri.parse('file:///solution.cs'));

  const editor = mon.editor.create(container, {
    model,
    language: 'csharp',
    theme: 'vs',
    automaticLayout: true,
    minimap: { enabled: true, maxColumn: 80 },
    fontFamily:
      "'Cascadia Code', 'JetBrains Mono', 'Fira Code', Consolas, 'Courier New', monospace",
    fontSize: 14,
    lineNumbers: 'on',
    renderWhitespace: 'selection',
    scrollBeyondLastLine: false,
    tabSize: 4,
    insertSpaces: true,
    wordWrap: 'off',
    roundedSelection: true,
    cursorBlinking: 'smooth',
    smoothScrolling: true,
    padding: { top: 12, bottom: 12 },
    suggestOnTriggerCharacters: true,
    quickSuggestions: true,
    bracketPairColorization: { enabled: true },
    guides: { bracketPairs: true, indentation: true },
  });

  return editor;
}

export function setEditorTheme(editor: CsEditor | null | undefined, dark: boolean): void {
  if (editor) {
    monaco.editor.setTheme(dark ? 'vs-dark' : 'vs');
  }
}

export function revealLine(editor: CsEditor, line: number, column = 1): void {
  const pos = { lineNumber: Math.max(1, line), column: Math.max(1, column) };
  editor.revealPositionInCenter(pos);
  editor.setPosition(pos);
}

export { monaco };
