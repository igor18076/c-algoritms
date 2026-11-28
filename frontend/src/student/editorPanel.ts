// Центральная панель: Monaco-редактор + панель действий.
import type { CompileDiagnostic } from '../api/types';
import { el } from '../core/utils';
import { createCsEditor, monaco, setEditorTheme, type CsEditor } from '../monaco/monaco';

export interface EditorActions {
  onRun: () => void;
  onCheck: () => void;
  onTrace: () => void;
  onEditInput: () => void;
  onRandomArray: () => void;
  onResetCode: () => void;
  onNextProblem: () => void;
}

const EXEC_LINE_CLASS = 'exec-line';
const EXEC_GUTTER_CLASS = 'exec-line-gutter';

export class EditorPanel {
  readonly editor: CsEditor;
  private pane: HTMLElement;
  private toolbar: HTMLElement;
  private host: HTMLElement;
  private lineDecorations: string[] = [];
  private fullscreen = false;
  private busy: HTMLButtonElement[] = [];

  constructor(container: HTMLElement, initialCode: string, actions: EditorActions, onChange: (code: string) => void) {
    // `container` — это уже готовая панель (.pane.pane--editor).
    this.pane = container;

    this.toolbar = el('div', { className: 'editor-toolbar' });
    this.host = el('div', { className: 'editor-host' });

    const runBtn = toolBtn('▶ Запустить код', 'btn--primary', actions.onRun, 'Запустить код на текущих входных данных');
    const checkBtn = toolBtn('✔ Проверить решение', 'btn--success', actions.onCheck, 'Запустить полную проверку по всем тестам');
    const traceBtn = toolBtn('🎬 Визуализация', '', actions.onTrace, 'Запустить визуализацию выполнения');
    const inputBtn = toolBtn('⌨ Ввод', 'btn--ghost', actions.onEditInput, 'Изменить входные данные');
    const randomBtn = toolBtn('🎲 Массив', 'btn--ghost', actions.onRandomArray, 'Сгенерировать случайный массив');
    const resetBtn = toolBtn('↺ Сброс', 'btn--ghost', actions.onResetCode, 'Сбросить код к заготовке');
    const nextBtn = toolBtn('Следующая →', 'btn--ghost', actions.onNextProblem, 'Перейти к следующей задаче');
    const fsBtn = toolBtn('⛶', 'btn--ghost', () => this.toggleFullscreen(), 'Полноэкранный режим редактора');
    fsBtn.classList.add('btn--icon');

    this.toolbar.append(runBtn, checkBtn, traceBtn);
    this.toolbar.appendChild(el('span', { className: 'spacer' }));
    this.toolbar.append(inputBtn, randomBtn, resetBtn, nextBtn, fsBtn);
    this.busy = [runBtn, checkBtn, traceBtn];

    this.pane.appendChild(this.toolbar);
    this.pane.appendChild(this.host);

    this.editor = createCsEditor(this.host, initialCode);
    this.editor.onDidChangeModelContent(() => onChange(this.editor.getValue()));
  }

  getValue(): string {
    return this.editor.getValue();
  }

  setValue(code: string): void {
    if (code !== this.editor.getValue()) {
      this.editor.setValue(code);
    }
  }

  setTheme(dark: boolean): void {
    setEditorTheme(this.editor, dark);
  }

  setBusy(on: boolean): void {
    for (const b of this.busy) b.disabled = on;
  }

  highlightLine(line: number | null): void {
    const newDecorations: monaco.editor.IModelDeltaDecoration[] = [];
    if (line && line > 0) {
      newDecorations.push({
        range: new monaco.Range(line, 1, line, 1),
        options: { isWholeLine: true, className: EXEC_LINE_CLASS, linesDecorationsClassName: EXEC_GUTTER_CLASS },
      });
      this.editor.revealLineInCenterIfOutsideViewport(line);
    }
    this.lineDecorations = this.editor.deltaDecorations(this.lineDecorations, newDecorations);
  }

  showErrors(diagnostics: CompileDiagnostic[], exceptionLine?: number | null): void {
    const model = this.editor.getModel();
    if (!model) return;
    const markers: monaco.editor.IMarkerData[] = diagnostics
      .filter((d) => d.isError)
      .map((d) => ({
        severity: monaco.MarkerSeverity.Error,
        startLineNumber: Math.max(1, d.line || 1),
        startColumn: Math.max(1, d.column || 1),
        endLineNumber: Math.max(1, d.line || 1),
        endColumn: Math.max(2, (d.column || 1) + 1),
        message: d.message || 'Ошибка компиляции',
        source: d.code || 'compile',
      }));
    if (exceptionLine && !diagnostics.length) {
      markers.push({
        severity: monaco.MarkerSeverity.Error,
        startLineNumber: Math.max(1, exceptionLine),
        startColumn: 1,
        endLineNumber: Math.max(1, exceptionLine),
        endColumn: 1000,
        message: 'Ошибка выполнения',
        source: 'runtime',
      });
    }
    monaco.editor.setModelMarkers(model, 'algolab', markers);
  }

  clearErrors(): void {
    const model = this.editor.getModel();
    if (model) monaco.editor.setModelMarkers(model, 'algolab', []);
  }

  clearHighlight(): void {
    this.lineDecorations = this.editor.deltaDecorations(this.lineDecorations, []);
  }

  toggleFullscreen(): void {
    this.fullscreen = !this.fullscreen;
    this.pane.classList.toggle('editor-host--fullscreen', false);
    if (this.fullscreen) {
      this.pane.classList.add('editor-host--fullscreen');
      document.body.style.overflow = 'hidden';
    } else {
      this.pane.classList.remove('editor-host--fullscreen');
      document.body.style.overflow = '';
    }
    this.editor.layout();
  }

  layout(): void {
    this.editor.layout();
  }

  focus(): void {
    this.editor.focus();
  }

  dispose(): void {
    const model = this.editor.getModel();
    this.editor.dispose();
    model?.dispose();
  }
}

function toolBtn(label: string, extraClass: string, onClick: () => void, title: string): HTMLButtonElement {
  const btn = el('button', {
    className: `btn ${extraClass}`.trim(),
    text: label,
    title,
    'aria-label': title,
    type: 'button',
  });
  btn.addEventListener('click', onClick);
  return btn;
}
