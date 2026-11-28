// Нижняя панель результатов: тесты, консоль, статистика, диагностика, трассировка, попытки.
import type { Frame } from './viz/traceModel';
import { el, clear } from '../core/utils';

interface Tab {
  id: string;
  label: string;
  icon: string;
  hint: string;
}

const TABS: Tab[] = [
  { id: 'tests', label: 'Тесты', icon: '🧪', hint: 'Результаты автоматической проверки по всем тестам' },
  { id: 'console', label: 'Консоль', icon: '⌨️', hint: 'Результат запуска на выбранных входных данных' },
  { id: 'trace', label: 'Трассировка', icon: '🔍', hint: 'Переменные и журнал пошагового исполнения' },
  { id: 'stats', label: 'Статистика', icon: '📈', hint: 'Счётчики операций и время выполнения' },
  { id: 'diag', label: 'Диагностика', icon: '⚠️', hint: 'Ошибки компиляции и пояснения' },
  { id: 'submissions', label: 'Попытки', icon: '🗂️', hint: 'История ваших попыток проверки' },
];

export class ResultsPanel {
  private container: HTMLElement;
  private tabBar: HTMLElement;
  private body: HTMLElement;
  private contents = new Map<string, HTMLElement>();
  private tabButtons = new Map<string, HTMLButtonElement>();
  private activeTab = 'tests';
  private onActivate: ((id: string) => void) | null = null;
  private emptyByTab = new Map<string, string>();

  constructor(container: HTMLElement) {
    this.container = container;
    const pane = el('div', { className: 'pane pane--bottom' });
    this.tabBar = el('div', { className: 'bottom-tabs', role: 'tablist' });
    this.body = el('div', { className: 'pane__body pane__body--padless' });
    pane.appendChild(this.tabBar);
    pane.appendChild(this.body);
    container.appendChild(pane);

    for (const tab of TABS) {
      const btn = el('button', {
        className: 'tab',
        role: 'tab',
        'aria-selected': 'false',
        title: tab.hint,
        type: 'button',
      });
      btn.appendChild(el('span', { className: 'tab__icon', text: tab.icon }));
      btn.appendChild(el('span', { className: 'tab__label', text: tab.label }));
      btn.addEventListener('click', () => this.setActive(tab.id, true));
      this.tabButtons.set(tab.id, btn);
      this.tabBar.appendChild(btn);
    }

    // Стартовые подсказки для пустых вкладок.
    this.emptyByTab.set('tests', 'Здесь появятся результаты проверки. Напишите решение и нажмите «✔ Проверить».');
    this.emptyByTab.set('console', 'Здесь появится результат запуска. Нажмите «▶ Запустить», чтобы выполнить код на выбранных входных данных.');
    this.emptyByTab.set('trace', 'Здесь появится журнал выполнения. Нажмите «🎬 Визуализировать» для пошагового просмотра.');
    this.emptyByTab.set('stats', 'Здесь появятся счётчики операций после запуска или проверки решения.');
    this.emptyByTab.set('diag', 'Здесь появятся ошибки компиляции и пояснения к ним.');
    this.emptyByTab.set('submissions', 'Здесь появится история ваших проверок.');

    this.setActive('tests');
  }

  setTabActivationHandler(fn: (id: string) => void): void {
    this.onActivate = fn;
  }

  private setActive(id: string, fromUser = false): void {
    this.activeTab = id;
    this.tabButtons.forEach((btn, key) => {
      const active = key === id;
      btn.classList.toggle('tab--active', active);
      btn.setAttribute('aria-selected', String(active));
    });
    const content = this.contents.get(id);
    clear(this.body);
    if (content) this.body.appendChild(content);
    else this.body.appendChild(this.state(this.emptyByTab.get(id) ?? 'Нет данных.', '🗒️'));
    if (fromUser && this.onActivate) this.onActivate(id);
  }

  setContent(id: string, node: HTMLElement): void {
    this.contents.set(id, node);
    if (this.activeTab === id) {
      clear(this.body);
      this.body.appendChild(node);
    }
  }

  /** Удалить содержимое вкладки (и показать стартовую подсказку). */
  clearContent(id: string): void {
    this.contents.delete(id);
    if (this.activeTab === id) {
      clear(this.body);
      this.body.appendChild(this.state(this.emptyByTab.get(id) ?? 'Нет данных.', '🗒️'));
    }
  }

  setCount(id: string, count: number): void {
    const btn = this.tabButtons.get(id);
    if (!btn) return;
    const existing = btn.querySelector('.tab__count');
    if (existing) existing.remove();
    if (count > 0) {
      btn.appendChild(el('span', { className: 'tab__count', text: String(count) }));
    }
  }

  activate(id: string): void {
    this.setActive(id, false);
  }

  getActive(): string {
    return this.activeTab;
  }

  state(text: string, icon = '🗒️'): HTMLElement {
    const s = el('div', { className: 'state' });
    s.appendChild(el('div', { className: 'state__icon', text: icon }));
    s.appendChild(el('div', { className: 'state__text', text }));
    return s;
  }

  loading(text = 'Выполняется…', details?: string): HTMLElement {
    const s = el('div', { className: 'state state--loading' });
    s.appendChild(el('div', { className: 'spinner spinner--lg' }));
    s.appendChild(el('div', { className: 'state__title', text }));
    if (details) s.appendChild(el('div', { className: 'state__text', text: details }));
    return s;
  }
}

// Рендер вкладки «Трассировка»: текущая операция, локальные переменные,
// стек вызовов, возвращаемое значение и журнал последних шагов.
export function renderTraceTab(frame: Frame | null, recent: Frame[] = []): HTMLElement {
  const wrap = el('div', { className: 'pane__body trace-tab' });
  if (!frame) {
    wrap.appendChild(el('div', { className: 'state' }, [
      el('div', { className: 'state__icon', text: '🔍' }),
      el('div', { className: 'state__text', text: 'Запустите визуализацию, чтобы увидеть журнал выполнения.' }),
    ]));
    return wrap;
  }

  // Текущая операция — самое важное, поэтому сверху.
  const op = el('div', { className: 'trace-op' });
  op.appendChild(el('span', { className: 'badge trace-op__badge', text: frame.eventLabel }));
  op.appendChild(el('span', { className: 'trace-op__line', text: `строка ${frame.line || '—'} · шаг ${frame.index + 1}` }));
  op.appendChild(el('div', { className: 'trace-op__text', text: frame.description }));
  wrap.appendChild(op);

  const grid = el('div', { className: 'trace-grid' });

  const varsBlock = el('div', { className: 'trace-block' });
  varsBlock.appendChild(el('h4', { className: 'problem__label', text: 'Локальные переменные' }));
  if (frame.variables.length === 0) {
    varsBlock.appendChild(el('div', { className: 'muted', text: 'На этом шаге переменных нет.' }));
  } else {
    const tbl = el('div', { className: 'kv' });
    for (const v of frame.variables) {
      tbl.appendChild(el('div', { className: 'kv__k', text: v.name }));
      tbl.appendChild(el('div', { className: 'kv__v' }, [
        el('span', { className: 'trace-var-type', text: v.type }),
        document.createTextNode(v.value),
      ]));
    }
    varsBlock.appendChild(tbl);
  }
  grid.appendChild(varsBlock);

  const stackBlock = el('div', { className: 'trace-block' });
  stackBlock.appendChild(el('h4', { className: 'problem__label', text: 'Стек вызовов' }));
  if (frame.callStack.length === 0) {
    stackBlock.appendChild(el('div', { className: 'muted', text: '—' }));
  } else {
    const stack = el('div', { className: 'stack-list' });
    frame.callStack.slice().reverse().forEach((m, i) => {
      const row = el('div', { className: `stack-row${i === 0 ? ' stack-row--top' : ''}` });
      row.appendChild(el('span', { className: 'stack-row__depth', text: String(frame.callStack.length - i) }));
      row.appendChild(el('span', { className: 'mono', text: `${m}()` }));
      stack.appendChild(row);
    });
    stackBlock.appendChild(stack);
  }
  stackBlock.appendChild(el('h4', { className: 'problem__label mt-2', text: 'Возвращаемое значение' }));
  stackBlock.appendChild(el('div', { className: 'problem__block problem__block--code', text: frame.returnValue ?? '—' }));
  grid.appendChild(stackBlock);

  wrap.appendChild(grid);

  if (recent.length) {
    wrap.appendChild(el('h4', { className: 'problem__label mt-2', text: 'Журнал последних шагов' }));
    const log = el('div', { className: 'trace-log' });
    recent.forEach((f, i) => {
      const row = el('div', {
        className: `trace-log__row${i === recent.length - 1 ? ' trace-log__row--current' : ''}`,
      });
      row.appendChild(el('span', { className: 'trace-log__step', text: `#${f.index + 1}` }));
      row.appendChild(el('span', { className: 'trace-log__line', text: `стр. ${f.line || '—'}` }));
      row.appendChild(el('span', { className: 'trace-log__text', text: f.description }));
      log.appendChild(row);
    });
    wrap.appendChild(log);
  }

  return wrap;
}
