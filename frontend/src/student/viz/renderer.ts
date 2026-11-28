// Визуализация массива: горизонтальные ячейки (cells) и анимированные столбцы (bars).
// DOM-элементы пересоздаются на каждый кадр, но геометрия «старых» элементов
// запоминается и применяется перед новой — за счёт CSS-transition элементы
// плавно переезжают на новые позиции (обмены, сортировки).
import type { Frame, HighlightRole, Pointer } from './traceModel';

export const ROLE_COLOR: Record<HighlightRole, string> = {
  read: '#eab308',
  write: '#ef4444',
  compare: '#f59e0b',
  pivot: '#8b5cf6',
  sorted: '#22c55e',
  excluded: '#9ca3af',
};

export const ROLE_LABEL: Record<HighlightRole, string> = {
  read: 'читается',
  write: 'изменён',
  compare: 'сравнивается',
  pivot: 'опорный',
  sorted: 'на месте',
  excluded: 'вне диапазона',
};

const POINTER_META: Record<Pointer['role'], { label: string; className: string }> = {
  left: { label: 'left', className: 'viz-pointer--left' },
  mid: { label: 'mid', className: 'viz-pointer--mid' },
  right: { label: 'right', className: 'viz-pointer--right' },
};

interface ItemGeometry {
  x: number;
  y: number;
  w: number;
  h: number;
  rectY?: number;
  rectH?: number;
  labelY?: number;
}

interface PointerGeometry {
  x: number;
  y: number;
}

interface VizPrev {
  mode: 'bars' | 'cells';
  items: Map<number, ItemGeometry>;
  pointers: Map<string, PointerGeometry>;
}

const prevByContainer = new WeakMap<HTMLElement, VizPrev>();

interface ItemParts {
  root: HTMLElement;
  rect: HTMLElement;
  value: HTMLElement;
  roleLabel?: HTMLElement;
}

export function renderViz(container: HTMLElement, frame: Frame | null, mode: 'bars' | 'cells'): void {
  const width = Math.max(container.clientWidth, 60);
  const height = Math.max(container.clientHeight, 60);

  if (!frame) {
    prevByContainer.delete(container);
    container.replaceChildren(emptyState('Нет данных трассировки.\nНажмите «🎬 Визуализировать», чтобы увидеть выполнение кода по шагам.', '📊'));
    return;
  }

  const array = frame.array;
  if (!array || array.length === 0) {
    prevByContainer.delete(container);
    container.replaceChildren(emptyState('Массив пуст — визуализировать нечего.\nПроверьте входные данные (кнопка «Данные»).', '🫙'));
    return;
  }

  if (array.length > 500) {
    prevByContainer.delete(container);
    container.replaceChildren(
      emptyState(`Массив из ${array.length} элементов слишком велик для визуализации.\nУменьшите входные данные, чтобы увидеть шаги.`, '🔍'),
    );
    return;
  }

  const prev = prevByContainer.get(container);
  const stage = document.createElement('div');
  stage.className = 'viz-stage';

  if (mode === 'cells') {
    renderCells(stage, array, frame, width, height, prev?.mode === 'cells' ? prev : null);
  } else {
    renderBars(stage, array, frame, width, height, prev?.mode === 'bars' ? prev : null);
  }

  container.replaceChildren(stage);

  // Запоминаем целевую геометрию для следующей анимации.
  const next: VizPrev = { mode, items: new Map(), pointers: new Map() };
  stage.querySelectorAll<HTMLElement>('[data-viz-key]').forEach((el) => {
    const key = Number(el.dataset.vizKey);
    next.items.set(key, {
      x: parseFloat(el.dataset.tx ?? '0'),
      y: parseFloat(el.dataset.ty ?? '0'),
      w: parseFloat(el.dataset.tw ?? '0'),
      h: parseFloat(el.dataset.th ?? '0'),
      rectY: el.dataset.rectY != null ? parseFloat(el.dataset.rectY) : undefined,
      rectH: el.dataset.rectH != null ? parseFloat(el.dataset.rectH) : undefined,
      labelY: el.dataset.labelY != null ? parseFloat(el.dataset.labelY) : undefined,
    });
  });
  stage.querySelectorAll<HTMLElement>('[data-viz-pointer]').forEach((el) => {
    next.pointers.set(el.dataset.vizPointer!, {
      x: parseFloat(el.dataset.tx ?? '0'),
      y: parseFloat(el.dataset.ty ?? '0'),
    });
  });
  prevByContainer.set(container, next);

  // Запускаем переход: стартовая геометрия уже применена, форсируем reflow
  // и выставляем конечную — CSS анимирует изменение.
  void stage.offsetWidth;
  requestAnimationFrame(() => {
    if (!stage.isConnected) return;
    stage.querySelectorAll<HTMLElement>('[data-viz-key][data-final]').forEach((el) => {
      el.style.transform = `translate(${el.dataset.tx}px, ${el.dataset.ty}px)`;
      el.style.width = `${el.dataset.tw}px`;
      el.style.height = `${el.dataset.th}px`;
      el.style.opacity = '1';
      delete el.dataset.final;
    });
    stage.querySelectorAll<HTMLElement>('[data-viz-pointer][data-final]').forEach((el) => {
      el.style.transform = `translate(${el.dataset.tx}px, ${el.dataset.ty}px)`;
      el.style.opacity = '1';
      delete el.dataset.final;
    });
    stage.querySelectorAll<HTMLElement>('[data-viz-bar][data-final]').forEach((el) => {
      el.style.top = `${el.dataset.ty}px`;
      el.style.height = `${el.dataset.th}px`;
      delete el.dataset.final;
    });
    stage.querySelectorAll<HTMLElement>('[data-viz-value][data-final]').forEach((el) => {
      el.style.top = `${el.dataset.ty}px`;
      delete el.dataset.final;
    });
  });
}

// ---------- Ячейки ----------

function renderCells(
  stage: HTMLElement,
  array: number[],
  frame: Frame,
  width: number,
  height: number,
  prev: VizPrev | null,
): void {
  const n = array.length;
  const gap = n > 18 ? 4 : 8;
  const maxCell = 58;
  const minCell = 22;
  const topSpace = 34; // указатели
  const bottomSpace = 34; // индексы + роли

  // Одна горизонтальная строка для небольших массивов, иначе — сетка.
  let cols = n;
  if (n > 14 || n * (minCell + gap) - gap > width - 24) {
    cols = Math.max(1, Math.min(n, Math.floor((width - 24 + gap) / (minCell + gap))));
  }
  const rows = Math.ceil(n / cols);
  const cell = Math.max(minCell, Math.min(maxCell, Math.floor((width - 24 - gap * (cols - 1)) / cols)));
  const totalW = cols * cell + (cols - 1) * gap;
  const totalH = rows * cell + (rows - 1) * gap;
  const startX = Math.max(12, (width - totalW) / 2);
  const startY = Math.max(topSpace, (height - totalH) / 2 + 4);

  const roleMap = new Map(frame.highlights.map((h) => [h.index, h.role]));

  const indexEls: HTMLElement[] = [];

  for (let i = 0; i < n; i++) {
    const r = Math.floor(i / cols);
    const c = i % cols;
    const x = startX + c * (cell + gap);
    const y = startY + r * (cell + gap);
    const role = roleMap.get(i);
    const key = frame.ids[i] ?? i;

    const root = element('div', 'viz-cell');
    root.dataset.vizKey = String(key);
    root.dataset.tx = String(x);
    root.dataset.ty = String(y);
    root.dataset.tw = String(cell);
    root.dataset.th = String(cell);
    applyRoleClass(root, role);
    root.title = role
      ? `array[${i}] = ${array[i]} — ${ROLE_LABEL[role]}`
      : `array[${i}] = ${array[i]}`;

    const value = element('span', 'viz-cell__value');
    value.textContent = String(array[i]);
    value.style.fontSize = `${Math.max(9, Math.min(16, Math.round(cell * 0.32)))}px`;
    root.appendChild(value);

    // Плавный старт из прошлой позиции, если элемент уже был на экране.
    const old = prev?.items.get(key);
    if (old) {
      root.style.transform = `translate(${old.x}px, ${old.y}px)`;
      root.style.width = `${old.w}px`;
      root.style.height = `${old.h}px`;
      root.dataset.final = '1';
    } else {
      root.classList.add('viz-item--enter');
      root.style.transform = `translate(${x}px, ${y}px)`;
      root.style.width = `${cell}px`;
      root.style.height = `${cell}px`;
    }
    stage.appendChild(root);

    const idx = element('div', 'viz-index');
    idx.textContent = String(i);
    idx.style.left = `${x + cell / 2}px`;
    idx.style.top = `${y + cell + 4}px`;
    stage.appendChild(idx);
    indexEls.push(idx);
  }

  void indexEls;

  // Указатели left/mid/right — только если они есть в фактической трассе.
  const stack = new Map<number, number>();
  for (const p of frame.pointers) {
    if (p.index < 0 || p.index >= n) continue;
    const row = Math.floor(p.index / cols);
    const col = p.index % cols;
    const x = startX + col * (cell + gap) + cell / 2;
    const level = stack.get(p.index) ?? 0;
    stack.set(p.index, level + 1);
    const y = startY + row * (cell + gap) - 8 - level * 20;

    const meta = POINTER_META[p.role];
    const el = element('div', `viz-pointer ${meta.className}`);
    el.dataset.vizPointer = `${p.role}:${p.name}`;
    el.dataset.tx = String(x);
    el.dataset.ty = String(y);
    el.textContent = p.name;
    el.title = `${p.name} = ${p.index}`;
    const old = prev?.pointers.get(el.dataset.vizPointer);
    if (old) {
      el.style.transform = `translate(${old.x}px, ${old.y}px)`;
      el.dataset.final = '1';
    } else {
      el.style.transform = `translate(${x}px, ${y}px)`;
      el.style.opacity = '1';
    }
    stage.appendChild(el);
  }
}

// ---------- Столбцы ----------

function renderBars(
  stage: HTMLElement,
  array: number[],
  frame: Frame,
  width: number,
  height: number,
  prev: VizPrev | null,
): void {
  const n = array.length;
  const padX = 16;
  const padTop = 28;
  const padBottom = n <= 24 ? 52 : 34;
  const innerW = Math.max(20, width - padX * 2);
  const innerH = Math.max(30, height - padTop - padBottom);

  const maxV0 = Math.max(0, ...array);
  const minV = Math.min(0, ...array);
  const maxV = maxV0 === 0 && minV === 0 ? 1 : maxV0;
  const span = Math.max(maxV - minV, 1);
  const baselineY = padTop + (maxV / span) * innerH;

  const step = innerW / n;
  const gap = n > 40 ? 1 : Math.min(6, step * 0.22);
  const barW = Math.max(2, step - gap);
  const showValues = n <= 30;
  const showRoleText = n <= 8;
  const roleMap = new Map(frame.highlights.map((h) => [h.index, h.role]));

  if (minV < 0) {
    const zero = element('div', 'viz-zero');
    zero.style.top = `${baselineY}px`;
    zero.style.left = `${padX}px`;
    zero.style.width = `${innerW}px`;
    stage.appendChild(zero);
  }

  for (let i = 0; i < n; i++) {
    const v = array[i];
    const role = roleMap.get(i);
    const key = frame.ids[i] ?? i;
    const barH = Math.max(1, (Math.abs(v) / span) * innerH);
    const barY = v >= 0 ? baselineY - barH : baselineY;
    const x = padX + i * step + (step - barW) / 2;
    // Для отрицательных значений подпись ставим над нулевой линией,
    // иначе она наезжает на подписи индексов у нижнего края.
    const labelY = v >= 0 ? Math.max(2, barY - 18) : Math.max(2, baselineY - 18);

    const root = element('div', 'viz-bar');
    root.dataset.vizKey = String(key);
    root.dataset.tx = String(x);
    root.dataset.ty = '0';
    root.dataset.tw = String(barW);
    root.dataset.th = '0';
    root.dataset.rectY = String(barY);
    root.dataset.rectH = String(barH);
    root.dataset.labelY = String(labelY);

    const rect = element('div', 'viz-bar__rect');
    if (role) {
      rect.classList.add(`viz-role--${role}`);
      rect.dataset.role = role;
    }
    rect.title = role ? `array[${i}] = ${v} — ${ROLE_LABEL[role]}` : `array[${i}] = ${v}`;
    rect.dataset.vizBar = '1';
    rect.dataset.ty = String(barY);
    rect.dataset.th = String(barH);
    rect.style.left = '0';
    rect.style.width = `${barW}px`;

    const label = element('div', 'viz-bar__value');
    label.dataset.vizValue = '1';
    label.dataset.ty = String(labelY);
    if (!showValues) label.style.display = 'none';
    label.textContent = String(v);

    root.append(rect, label);

    const old = prev?.items.get(key);
    if (old) {
      root.style.transform = `translate(${old.x}px, 0px)`;
      root.classList.add('viz-bar--animate');
      root.dataset.final = '1';
      // Стартовая геометрия самих частей для плавного перехода.
      if (typeof old.rectY === 'number') {
        rect.style.top = `${old.rectY}px`;
        rect.style.height = `${old.rectH ?? 1}px`;
        rect.dataset.final = '1';
        label.style.top = `${old.labelY ?? labelY}px`;
        label.dataset.final = '1';
      }
    } else {
      root.style.transform = `translate(${x}px, 0px)`;
      root.classList.add('viz-item--enter');
      rect.style.top = `${barY}px`;
      rect.style.height = `${barH}px`;
      label.style.top = `${labelY}px`;
    }

    root.style.left = '0';
    root.style.top = '0';
    root.style.width = `${barW}px`;
    root.style.height = '0';
    stage.appendChild(root);

    const idx = element('div', 'viz-index');
    idx.textContent = String(i);
    idx.style.left = `${x + barW / 2}px`;
    idx.style.top = `${height - padBottom + 8}px`;
    stage.appendChild(idx);

    if (role && showRoleText) {
      const roleEl = roleTag(role);
      roleEl.style.left = `${x + barW / 2}px`;
      roleEl.style.top = `${height - padBottom + 24}px`;
      stage.appendChild(roleEl);
    }
  }
}

// ---------- Общие ----------

function roleTag(role: HighlightRole): HTMLElement {
  const tag = element('div', 'viz-role-tag');
  tag.textContent = ROLE_LABEL[role];
  tag.dataset.role = role;
  return tag;
}

function applyRoleClass(el: HTMLElement, role: HighlightRole | undefined): void {
  el.dataset.role = role ?? 'default';
  if (role) el.classList.add(`viz-role--${role}`);
}

function emptyState(text: string, icon = '📊'): HTMLElement {
  const div = element('div', 'viz-empty');
  const iconEl = element('div', 'viz-empty__icon');
  iconEl.textContent = icon;
  const p = element('div', 'viz-empty__text');
  p.style.whiteSpace = 'pre-line';
  p.textContent = text;
  div.append(iconEl, p);
  return div;
}

function element(tag: string, className: string): HTMLElement {
  const el = document.createElement(tag);
  el.className = className;
  return el;
}

export function renderLegend(host: HTMLElement): void {
  const legend = element('div', 'viz-legend');
  const entries: [HighlightRole | 'default', string][] = [
    ['read', 'чтение'],
    ['compare', 'сравнение'],
    ['write', 'запись'],
    ['pivot', 'опорный'],
    ['sorted', 'на месте'],
    ['excluded', 'вне диапазона'],
  ];
  for (const [role, text] of entries) {
    const item = element('span', 'viz-legend__item');
    const dot = element('span', 'viz-legend__dot');
    dot.dataset.role = role;
    item.append(dot, document.createTextNode(text));
    legend.appendChild(item);
  }
  host.appendChild(legend);
}
