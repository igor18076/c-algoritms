// SVG-рендер визуализации: вертикальные столбцы (bars) или ячейки (cells).
import type { Frame, HighlightRole } from './traceModel';

export const ROLE_COLOR: Record<HighlightRole, string> = {
  read: '#eab308',
  write: '#ef4444',
  compare: '#eab308',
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
  excluded: 'исключён',
};

const DEFAULT_COLOR = '#3b82f6';

const SVG_NS = 'http://www.w3.org/2000/svg';

export function renderViz(
  container: HTMLElement,
  frame: Frame | null,
  mode: 'bars' | 'cells',
): void {
  while (container.firstChild) container.removeChild(container.firstChild);

  if (!frame) {
    container.appendChild(emptyState('Нет данных трассировки.\nНажмите «Запустить визуализацию».'));
    return;
  }

  const array = frame.array;
  if (!array || array.length === 0) {
    container.appendChild(emptyState('Массив пуст.'));
    return;
  }

  // Защита от чрезмерно больших массивов в визуализации.
  if (array.length > 500) {
    container.appendChild(emptyState(`Массив из ${array.length} элементов слишком велик для визуализации.\nУменьшите размер входных данных.`));
    return;
  }

  const width = Math.max(container.clientWidth, 40);
  const height = Math.max(container.clientHeight, 40);

  if (mode === 'cells') {
    container.appendChild(renderCells(array, frame.highlights, width, height));
  } else {
    container.appendChild(renderBars(array, frame.highlights, width, height));
  }
}

function emptyState(text: string): HTMLElement {
  const div = document.createElement('div');
  div.className = 'viz-empty';
  const icon = document.createElement('div');
  icon.className = 'viz-empty__icon';
  icon.textContent = '📊';
  const p = document.createElement('div');
  p.className = 'viz-empty__text';
  p.style.whiteSpace = 'pre-line';
  p.textContent = text;
  div.appendChild(icon);
  div.appendChild(p);
  return div;
}

function renderBars(
  array: number[],
  highlights: { index: number; role: HighlightRole }[],
  width: number,
  height: number,
): SVGSVGElement {
  const svg = createSvg(width, height);
  const n = array.length;
  const padX = 12;
  const padTop = 26;
  const padBottom = 44;
  const innerW = width - padX * 2;
  const innerH = height - padTop - padBottom;

  const maxVal = Math.max(1, ...array.map((v) => Math.abs(v)));
  const minVal = Math.min(0, ...array);
  const span = Math.max(maxVal - minVal, 1);

  const barW = Math.max(2, innerW / n);
  const gap = n > 30 ? 0 : Math.min(3, barW * 0.18);
  const step = innerW / n;
  const roleMap = new Map(highlights.map((h) => [h.index, h.role]));

  const showValues = n <= 30;

  for (let i = 0; i < n; i++) {
    const v = array[i];
    const role = roleMap.get(i);
    const color = role ? ROLE_COLOR[role] : DEFAULT_COLOR;

    // Нормализуем высоту относительно 0.
    const h = (Math.abs(v) / span) * innerH;
    const y0 = padTop + ((maxVal - Math.max(v, 0)) / span) * innerH;
    const x = padX + i * step;

    const rect = document.createElementNS(SVG_NS, 'rect');
    rect.setAttribute('x', String(x + gap / 2));
    rect.setAttribute('y', String(y0));
    rect.setAttribute('width', String(Math.max(1, step - gap)));
    rect.setAttribute('height', String(Math.max(1, h)));
    rect.setAttribute('rx', String(Math.min(3, step / 2)));
    rect.setAttribute('fill', color);
    if (role) {
      rect.setAttribute('stroke', darken(color));
      rect.setAttribute('stroke-width', '1.5');
    }
    rect.setAttribute('data-index', String(i));
    svg.appendChild(rect);

    if (showValues) {
      const text = document.createElementNS(SVG_NS, 'text');
      text.setAttribute('x', String(x + step / 2));
      text.setAttribute('y', String(y0 - 5));
      text.setAttribute('text-anchor', 'middle');
      text.setAttribute('font-size', n > 16 ? '9' : '11');
      text.setAttribute('fill', role ? color : 'currentColor');
      text.setAttribute('class', 'viz-value');
      text.textContent = String(v);
      svg.appendChild(text);
    }

    // Подпись роли (только для выделенных, если достаточно места).
    if (role && n <= 24) {
      const label = document.createElementNS(SVG_NS, 'text');
      label.setAttribute('x', String(x + step / 2));
      label.setAttribute('y', String(height - padBottom + 14));
      label.setAttribute('text-anchor', 'middle');
      label.setAttribute('font-size', '8.5');
      label.setAttribute('fill', color);
      label.textContent = ROLE_LABEL[role];
      svg.appendChild(label);
    }
  }

  // Индексная подпись.
  if (n <= 24) {
    for (let i = 0; i < n; i++) {
      const idx = document.createElementNS(SVG_NS, 'text');
      idx.setAttribute('x', String(padX + i * step + step / 2));
      idx.setAttribute('y', String(height - padBottom + 28));
      idx.setAttribute('text-anchor', 'middle');
      idx.setAttribute('font-size', '8');
      idx.setAttribute('fill', 'var(--text-3)');
      idx.textContent = String(i);
      svg.appendChild(idx);
    }
  }

  return svg;
}

function renderCells(
  array: number[],
  highlights: { index: number; role: HighlightRole }[],
  width: number,
  height: number,
): SVGSVGElement {
  const svg = createSvg(width, height);
  const n = array.length;
  const roleMap = new Map(highlights.map((h) => [h.index, h.role]));

  const cols = Math.max(1, Math.min(n, Math.floor(width / 58)));
  const rows = Math.ceil(n / cols);
  const cellSize = Math.min(48, Math.floor((width - 20) / cols));
  const gap = 6;
  const totalW = cols * (cellSize + gap) - gap;
  const totalH = rows * (cellSize + gap) - gap;
  const startX = Math.max(10, (width - totalW) / 2);
  const startY = Math.max(10, (height - totalH) / 2);

  for (let i = 0; i < n; i++) {
    const r = Math.floor(i / cols);
    const c = i % cols;
    const x = startX + c * (cellSize + gap);
    const y = startY + r * (cellSize + gap);
    const role = roleMap.get(i);
    const color = role ? ROLE_COLOR[role] : DEFAULT_COLOR;

    const rect = document.createElementNS(SVG_NS, 'rect');
    rect.setAttribute('x', String(x));
    rect.setAttribute('y', String(y));
    rect.setAttribute('width', String(cellSize));
    rect.setAttribute('height', String(cellSize));
    rect.setAttribute('rx', '7');
    rect.setAttribute('fill', color);
    rect.setAttribute('stroke', darken(color));
    rect.setAttribute('stroke-width', role ? '2' : '1');
    svg.appendChild(rect);

    const val = document.createElementNS(SVG_NS, 'text');
    val.setAttribute('x', String(x + cellSize / 2));
    val.setAttribute('y', String(y + cellSize / 2 + 4));
    val.setAttribute('text-anchor', 'middle');
    val.setAttribute('font-size', cellSize > 30 ? '13' : '10');
    val.setAttribute('font-weight', '700');
    val.setAttribute('fill', '#ffffff');
    val.textContent = String(array[i]);
    svg.appendChild(val);

    if (role) {
      const label = document.createElementNS(SVG_NS, 'text');
      label.setAttribute('x', String(x + cellSize / 2));
      label.setAttribute('y', String(y + cellSize + 11));
      label.setAttribute('text-anchor', 'middle');
      label.setAttribute('font-size', '8.5');
      label.setAttribute('fill', color);
      label.textContent = ROLE_LABEL[role];
      svg.appendChild(label);
    }
  }

  return svg;
}

function createSvg(width: number, height: number): SVGSVGElement {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('width', '100%');
  svg.setAttribute('height', '100%');
  svg.setAttribute('viewBox', `0 0 ${Math.max(1, width)} ${Math.max(1, height)}`);
  svg.style.display = 'block';
  return svg;
}

function darken(hex: string): string {
  // Простое затемнение для контрастной обводки.
  const map: Record<string, string> = {
    '#3b82f6': '#2563eb',
    '#eab308': '#ca8a04',
    '#ef4444': '#dc2626',
    '#8b5cf6': '#7c3aed',
    '#22c55e': '#16a34a',
    '#9ca3af': '#6b7280',
  };
  return map[hex] ?? hex;
}
