// Центральная панель: Monaco-редактор + понятная панель действий.
// Верхняя строка — три главных действия с пояснениями, вторая — данные,
// вспомогательные операции, индикатор автосохранения и справка.
import type { CompileDiagnostic } from '../api/types';
import { el } from '../core/utils';
import { createCsEditor, monaco, setEditorTheme, type CsEditor } from '../monaco/monaco';

export interface EditorActions {
  onRun: () => void;
  onCheck: () => void;
  onTrace: () => void;
  onEditInput: () => void;
  onIndividualInput: () => void;
  onRandomArray: () => void;
  onResetCode: () => void;
  onNextProblem: () => void;
  onHelp: () => void;
}

export type SaveState = 'idle' | 'pending' | 'saving' | 'saved' | 'error';

const EXEC_LINE_CLASS = 'exec-line';
const EXEC_GUTTER_CLASS = 'exec-line-gutter';

export class EditorPanel {
  readonly editor: CsEditor;
  private pane: HTMLElement;
  private host: HTMLElement;
  private lineDecorations: string[] = [];
  private fullscreen = false;
  private primaryButtons: HTMLButtonElement[] = [];
  private secondaryButtons: HTMLButtonElement[] = [];
  private nextBtn!: HTMLButtonElement;
  private fsBtn!: HTMLButtonElement;
  private inputPreview!: HTMLElement;
  private saveEl!: HTMLElement;
  private busyEl!: HTMLElement;
  private busyLabel!: HTMLElement;
  private onEscape = (e: KeyboardEvent): void => {
    if (e.key === 'Escape' && this.fullscreen) this.toggleFullscreen();
  };

  constructor(container: HTMLElement, initialCode: string, actions: EditorActions, onChange: (code: string) => void) {
    this.pane = container;

    const toolbar = el('div', { className: 'editor-toolbar' });
    const actionsRow = el('div', { className: 'editor-actions' });

    const runBtn = actionBtn('▶', 'Запустить', 'на ваших данных', 'btn--primary', actions.onRun,
      'Выполнить код на текущих входных данных и показать возвращаемое значение. Автотесты не запускаются.');
    const checkBtn = actionBtn('✔', 'Проверить', 'все тесты', 'btn--success', actions.onCheck,
      'Проверить решение на всех тестах задачи (открытых и скрытых) и получить оценку.');
    const traceBtn = actionBtn('🎬', 'Визуализация', 'по шагам', 'btn--accent', actions.onTrace,
      'Выполнить код с трассировкой и показать каждый шаг: массив, переменные, текущую строку.');

    actionsRow.append(runBtn, checkBtn, traceBtn);
    this.primaryButtons = [runBtn, checkBtn, traceBtn];

    const toolbarRight = el('div', { className: 'editor-toolbar__right' });
    this.busyEl = el('span', { className: 'editor-status editor-status--busy' });
    this.busyEl.hidden = true;
    this.busyEl.appendChild(el('span', { className: 'spinner' }));
    this.busyLabel = el('span', { className: 'editor-status__text', text: 'Выполняется…' });
    this.busyEl.appendChild(this.busyLabel);

    this.saveEl = el('span', { className: 'save-chip', title: 'Код автоматически сохраняется на сервере' });
    this.saveEl.dataset.state = 'idle';
    this.saveEl.appendChild(el('span', { className: 'save-chip__icon', text: '💾' }));
    this.saveEl.appendChild(el('span', { className: 'save-chip__text', text: 'Автосохранение' }));

    this.fsBtn = iconBtn('⛶', 'Полноэкранный режим редактора (Esc — выйти)', () => this.toggleFullscreen());
    toolbarRight.append(this.busyEl, this.saveEl, this.fsBtn);

    toolbar.append(actionsRow, el('span', { className: 'spacer' }), toolbarRight);
    this.pane.appendChild(toolbar);

    // Вторая строка: входные данные и вспомогательные действия.
    const subbar = el('div', { className: 'editor-subbar' });
    const dataBtn = subBtn('✏', 'Данные', actions.onEditInput, 'Изменить входные данные (JSON-аргументы метода)');
    const individualBtn = subBtn('🧑', 'Мой набор', actions.onIndividualInput, 'Загрузить ваш индивидуальный (воспроизводимый) набор входных данных');
    this.inputPreview = el('button', { className: 'input-preview', type: 'button', title: 'Входные данные' });
    this.inputPreview.addEventListener('click', actions.onEditInput);
    const randomBtn = iconBtn('🎲', 'Сгенерировать случайный массив в входных данных', actions.onRandomArray, 'btn--ghost btn--sm');
    const resetBtn = subBtn('↺', 'Сброс', actions.onResetCode, 'Вернуть код к исходной заготовке (с подтверждением)');
    this.nextBtn = subBtn('→', 'Далее', actions.onNextProblem, 'Перейти к следующей задаче');
    const helpBtn = iconBtn('?', 'Как работать с редактором и кнопками', actions.onHelp, 'btn--ghost btn--icon');

    subbar.append(dataBtn, individualBtn, this.inputPreview, randomBtn, resetBtn, this.nextBtn, el('span', { className: 'spacer' }), helpBtn);
    this.secondaryButtons = [dataBtn, individualBtn, randomBtn, resetBtn, this.nextBtn];
    this.pane.appendChild(subbar);

    this.host = el('div', { className: 'editor-host' });
    this.pane.appendChild(this.host);

    this.editor = createCsEditor(this.host, initialCode);
    this.editor.onDidChangeModelContent(() => onChange(this.editor.getValue()));

    document.addEventListener('keydown', this.onEscape);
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

  /** Состояние занятости: блокируем действия и показываем, что именно выполняется. */
  setBusy(on: boolean, label = 'Выполняется…'): void {
    for (const b of [...this.primaryButtons, ...this.secondaryButtons]) b.disabled = on;
    this.busyEl.hidden = !on;
    this.saveEl.hidden = on;
    this.busyLabel.textContent = label;
    if (!on) {
      this.setNextEnabled(this.nextBtn.dataset.enabled !== 'false', this.nextBtn.dataset.reason);
    }
  }

  setSaveState(state: SaveState, at: Date | null = null): void {
    this.saveEl.dataset.state = state;
    const text = this.saveEl.querySelector('.save-chip__text')!;
    const icon = this.saveEl.querySelector('.save-chip__icon')!;
    switch (state) {
      case 'pending':
        icon.textContent = '•';
        text.textContent = 'Есть изменения';
        this.saveEl.title = 'Изменения будут сохранены автоматически через мгновение';
        break;
      case 'saving':
        icon.textContent = '⏳';
        text.textContent = 'Сохранение…';
        this.saveEl.title = 'Код сохраняется на сервере';
        break;
      case 'saved': {
        icon.textContent = '💾';
        const time = at ? at.toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' }) : '';
        text.textContent = time ? `Сохранено ${time}` : 'Сохранено';
        this.saveEl.title = 'Код сохранён на сервере — он будет доступен при следующем входе';
        break;
      }
      case 'error':
        icon.textContent = '⚠';
        text.textContent = 'Не сохранено';
        this.saveEl.title = 'Не удалось сохранить код. Проверьте соединение с сервером.';
        break;
      default:
        icon.textContent = '💾';
        text.textContent = 'Автосохранение';
        this.saveEl.title = 'Код автоматически сохраняется на сервере';
    }
  }

  /** Компактный предпросмотр выбранных входных данных. */
  setInputSummary(json: string): void {
    const compact = json.replace(/\s+/g, ' ').trim();
    const short = compact.length > 70 ? compact.slice(0, 67) + '…' : compact;
    this.inputPreview.textContent = short || 'Входные данные не заданы';
    this.inputPreview.title = `Входные данные: ${compact}\nНажмите, чтобы изменить`;
    this.inputPreview.dataset.empty = compact ? 'false' : 'true';
  }

  setNextEnabled(enabled: boolean, reason?: string): void {
    this.nextBtn.disabled = !enabled;
    this.nextBtn.dataset.enabled = String(enabled);
    this.nextBtn.dataset.reason = reason ?? '';
    this.nextBtn.title = enabled ? 'Перейти к следующей задаче' : (reason || 'Это последняя задача');
    this.nextBtn.classList.toggle('btn--dim', !enabled);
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
    this.pane.classList.toggle('editor-pane--fullscreen', this.fullscreen);
    document.body.classList.toggle('editor-fullscreen-open', this.fullscreen);
    this.fsBtn.textContent = this.fullscreen ? '⛶' : '⛶';
    this.fsBtn.title = this.fullscreen ? 'Выйти из полноэкранного режима (Esc)' : 'Полноэкранный режим редактора (Esc — выйти)';
    this.fsBtn.setAttribute('aria-pressed', String(this.fullscreen));
    this.editor.layout();
    if (this.fullscreen) this.editor.focus();
  }

  layout(): void {
    this.editor.layout();
  }

  focus(): void {
    this.editor.focus();
  }

  dispose(): void {
    document.removeEventListener('keydown', this.onEscape);
    document.body.classList.remove('editor-fullscreen-open');
    const model = this.editor.getModel();
    this.editor.dispose();
    model?.dispose();
  }
}

function actionBtn(
  icon: string,
  label: string,
  hint: string,
  extraClass: string,
  onClick: () => void,
  title: string,
): HTMLButtonElement {
  const btn = el('button', {
    className: `btn action-btn ${extraClass}`,
    type: 'button',
    title,
    'aria-label': `${label}: ${hint}. ${title}`,
  });
  btn.appendChild(el('span', { className: 'action-btn__icon', text: icon }));
  const text = el('span', { className: 'action-btn__text' });
  text.appendChild(el('span', { className: 'action-btn__label', text: label }));
  text.appendChild(el('span', { className: 'action-btn__hint', text: hint }));
  btn.appendChild(text);
  btn.addEventListener('click', onClick);
  return btn;
}

function iconBtn(text: string, title: string, onClick: () => void, extraClass = 'btn--ghost btn--icon'): HTMLButtonElement {
  const btn = el('button', {
    className: `btn ${extraClass}`.trim(),
    type: 'button',
    title,
    'aria-label': title,
    text,
  });
  btn.addEventListener('click', onClick);
  return btn;
}

function subBtn(icon: string, label: string, onClick: () => void, title: string): HTMLButtonElement {
  const btn = el('button', {
    className: 'btn btn--ghost btn--sm subbar-btn',
    type: 'button',
    title,
    'aria-label': title,
  });
  btn.appendChild(el('span', { className: 'subbar-btn__icon', text: icon }));
  btn.appendChild(el('span', { className: 'subbar-btn__label', text: label }));
  btn.addEventListener('click', onClick);
  return btn;
}
