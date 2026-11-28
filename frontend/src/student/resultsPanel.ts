// Нижняя панель результатов: тесты, консоль, статистика, диагностика, трассировка, попытки.
import type { Frame } from './viz/traceModel';
import { el, clear } from '../core/utils';

interface Tab {
  id: string;
  label: string;
  icon: string;
}

const TABS: Tab[] = [
  { id: 'tests', label: 'Тесты', icon: '🧪' },
  { id: 'console', label: 'Консоль', icon: '⌨️' },
  { id: 'trace', label: 'Трассировка', icon: '🔍' },
  { id: 'stats', label: 'Статистика', icon: '📈' },
  { id: 'diag', label: 'Диагностика', icon: '⚠️' },
  { id: 'submissions', label: 'Попытки', icon: '🗂️' },
];

export class ResultsPanel {
  private container: HTMLElement;
  private tabBar: HTMLElement;
  private body: HTMLElement;
  private contents = new Map<string, HTMLElement>();
  private tabButtons = new Map<string, HTMLButtonElement>();
  private activeTab = 'tests';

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
        text: tab.label,
        role: 'tab',
        'aria-selected': 'false',
      });
      btn.addEventListener('click', () => this.setActive(tab.id));
      this.tabButtons.set(tab.id, btn);
      this.tabBar.appendChild(btn);
    }

    this.setActive('tests');
  }

  private setActive(id: string): void {
    this.activeTab = id;
    this.tabButtons.forEach((btn, key) => {
      const active = key === id;
      btn.classList.toggle('tab--active', active);
      btn.setAttribute('aria-selected', String(active));
    });
    const content = this.contents.get(id);
    clear(this.body);
    if (content) this.body.appendChild(content);
    else this.body.appendChild(this.state('Нет данных. Запустите код или проверьте решение.'));
  }

  setContent(id: string, node: HTMLElement): void {
    this.contents.set(id, node);
    if (this.activeTab === id) {
      clear(this.body);
      this.body.appendChild(node);
    }
  }

  setCount(id: string, count: number): void {
    const btn = this.tabButtons.get(id);
    if (!btn) return;
    // Убираем старый счётчик.
    const existing = btn.querySelector('.tab__count');
    if (existing) existing.remove();
    if (count > 0) {
      btn.appendChild(el('span', { className: 'tab__count', text: String(count) }));
    }
  }

  activate(id: string): void {
    this.setActive(id);
  }

  state(text: string, icon = '🗒️'): HTMLElement {
    const s = el('div', { className: 'state' });
    s.appendChild(el('div', { className: 'state__icon', text: icon }));
    s.appendChild(el('div', { className: 'state__text', text }));
    return s;
  }

  loading(text = 'Выполняется…'): HTMLElement {
    const s = el('div', { className: 'state' });
    s.appendChild(el('div', { className: 'spinner spinner--lg' }));
    s.appendChild(el('div', { className: 'state__text', text }));
    return s;
  }
}

// Рендер вкладки «Трассировка» для текущего кадра.
export function renderTraceTab(frame: Frame | null): HTMLElement {
  const wrap = el('div', { className: 'pane__body' });
  if (!frame) {
    return wrap; // пусто — активный плеер ничего не выбрал
  }

  // Переменные
  wrap.appendChild(el('h4', { className: 'problem__label', text: 'Локальные переменные' }));
  if (frame.variables.length === 0) {
    wrap.appendChild(el('div', { className: 'muted', text: 'Переменные отсутствуют.' }));
  } else {
    const tbl = el('div', { className: 'kv' });
    for (const v of frame.variables) {
      tbl.appendChild(el('div', { className: 'kv__k', text: `${v.name}` }));
      tbl.appendChild(el('div', { className: 'kv__v', text: `${v.type ? v.type + ' ' : ''}${v.value}` }));
    }
    wrap.appendChild(tbl);
  }

  // Стек вызовов
  wrap.appendChild(el('h4', { className: 'problem__label', text: 'Стек вызовов' }));
  if (frame.callStack.length === 0) {
    wrap.appendChild(el('div', { className: 'muted', text: '—' }));
  } else {
    const stack = el('div', { className: 'problem__block', text: frame.callStack.slice().reverse().map((m, i) => `${'  '.repeat(i)}${m}()`).join('\n') });
    wrap.appendChild(stack);
  }

  // Возвращаемое значение
  wrap.appendChild(el('h4', { className: 'problem__label', text: 'Возвращаемое значение' }));
  wrap.appendChild(el('div', { className: 'problem__block problem__block--code', text: frame.returnValue ?? '—' }));

  // Текущая операция
  wrap.appendChild(el('h4', { className: 'problem__label', text: 'Текущая операция' }));
  wrap.appendChild(el('div', { className: 'problem__block', text: frame.description }));

  return wrap;
}
