// Дерево вызовов для рекурсивных алгоритмов (сортировка слиянием, быстрая и т.п.).
// Строится из фактических событий MethodEnter/MethodExit и подсвечивает
// активную ветку для текущего кадра.
import { el } from '../../core/utils';
import type { CallTreeNode, TraceModel } from './traceModel';

export function renderCallTree(
  host: HTMLElement,
  model: TraceModel,
  frameIndex: number,
  onSeek: (frameIndex: number) => void,
): void {
  while (host.firstChild) host.removeChild(host.firstChild);

  if (model.callTree.length === 0) {
    host.appendChild(el('div', { className: 'viz-empty viz-empty--inline' }, [
      el('div', { className: 'viz-empty__icon', text: '🌳' }),
      el('div', { className: 'viz-empty__text', text: 'Дерево вызовов появится после запуска рекурсивного алгоритма.' }),
    ]));
    return;
  }

  const wrap = el('div', { className: 'call-tree' });
  const head = el('div', { className: 'call-tree__head' });
  head.appendChild(el('span', { className: 'call-tree__title', text: 'Дерево вызовов' }));
  head.appendChild(el('span', { className: 'badge', text: `глубина ${model.maxDepth}` }));
  head.appendChild(el('span', { className: 'badge', text: `${model.callTree.length} выз.` }));
  wrap.appendChild(head);

  const scroll = el('div', { className: 'call-tree__scroll' });
  const list = el('div', { className: 'call-tree__list' });
  const max = 500;
  const nodes = model.callTree.slice(0, max);

  // Группируем по родителю для отрисовки в порядке появления.
  let activeEl: HTMLElement | null = null;
  for (const node of nodes) {
    const active = isActive(node, frameIndex);
    const row = el('button', {
      className: `call-tree__node${active ? ' call-tree__node--active' : ''}${node.endFrame != null ? ' call-tree__node--done' : ''}`,
      type: 'button',
      title: `Перейти к кадру ${node.startFrame + 1}`,
      style: `padding-left:${10 + node.depth * 16}px`,
    });
    row.setAttribute('aria-label', `Вызов ${node.method}, кадр ${node.startFrame + 1}`);
    if (node.endFrame != null) {
      row.appendChild(el('span', { className: 'call-tree__mark', text: '✓' }));
    } else {
      row.appendChild(el('span', { className: 'call-tree__mark', text: '●' }));
    }
    row.appendChild(el('span', { className: 'call-tree__method', text: `${node.method}()` }));
    if (node.endFrame != null && node.endFrame > node.startFrame) {
      row.appendChild(el('span', { className: 'call-tree__range', text: `шаги ${node.startFrame + 1}–${node.endFrame + 1}` }));
    }
    row.addEventListener('click', () => onSeek(node.startFrame));
    list.appendChild(row);
    if (active && node.depth === activeDepth(model, frameIndex)) activeEl = row;
  }
  if (model.callTree.length > max) {
    list.appendChild(el('div', { className: 'muted call-tree__more', text: `Показаны первые ${max} вызовов из ${model.callTree.length}.` }));
  }

  scroll.appendChild(list);
  wrap.appendChild(scroll);
  host.appendChild(wrap);

  if (activeEl) {
    requestAnimationFrame(() => {
      (activeEl as HTMLElement).scrollIntoView({ block: 'nearest' });
    });
  }
}

function isActive(node: CallTreeNode, frameIndex: number): boolean {
  return frameIndex >= node.startFrame && (node.endFrame == null || frameIndex <= node.endFrame);
}

function activeDepth(model: TraceModel, frameIndex: number): number {
  let depth = 0;
  for (const node of model.callTree) {
    if (isActive(node, frameIndex)) depth = Math.max(depth, node.depth);
  }
  return depth;
}
