// Левая панель: условие задачи, примеры, ограничения, подсказки.
import type { ProblemView } from '../api/types';
import { LEVEL_COLOR } from '../api/types';
import { el } from '../core/utils';

export function renderProblemPanel(container: HTMLElement, problem: ProblemView): void {
  const body = el('div', { className: 'pane__body' });

  const meta = el('div', { className: 'problem__meta' });
  const levelBadge = el('span', {
    className: 'badge badge--dot',
    text: problem.levelDisplay || problem.level,
    style: `color: ${LEVEL_COLOR[problem.level] ?? 'var(--primary-2)'}`,
  });
  meta.appendChild(levelBadge);
  if (problem.categoryDisplay) {
    meta.appendChild(el('span', { className: 'badge', text: problem.categoryDisplay }));
  }
  if (problem.complexity) {
    meta.appendChild(el('span', { className: 'badge', text: problem.complexity }));
  }
  body.appendChild(meta);

  body.appendChild(el('h2', { className: 'problem__title', text: problem.title }));
  if (problem.description) {
    body.appendChild(el('p', { className: 'problem__desc', text: problem.description }));
  }

  if (problem.formalStatement) {
    body.appendChild(section('Условие'));
    body.appendChild(el('div', { className: 'problem__text', text: problem.formalStatement }));
  }

  if (problem.inputFormat) {
    body.appendChild(section('Формат ввода'));
    body.appendChild(el('div', { className: 'problem__block', text: problem.inputFormat }));
  }
  if (problem.outputFormat) {
    body.appendChild(section('Формат вывода'));
    body.appendChild(el('div', { className: 'problem__block', text: problem.outputFormat }));
  }
  if (problem.constraints) {
    body.appendChild(section('Ограничения'));
    body.appendChild(el('div', { className: 'problem__block', text: problem.constraints }));
  }

  if (problem.methodSignature) {
    body.appendChild(section('Сигнатура метода'));
    body.appendChild(el('div', { className: 'problem__sig', text: problem.methodSignature }));
  }

  if (problem.examples) {
    body.appendChild(section('Примеры'));
    body.appendChild(el('div', { className: 'problem__block problem__block--code', text: problem.examples }));
  }

  if (problem.publicTests.length) {
    body.appendChild(section('Открытые тесты'));
    for (const t of problem.publicTests) {
      const block = el('div', { className: 'problem__block' });
      block.appendChild(el('div', { className: 'mono', text: `${t.name}: ввод ${t.input} → ожидается ${t.expected}` }));
      body.appendChild(block);
    }
  }

  if (problem.hints.length) {
    body.appendChild(section('Подсказки'));
    problem.hints.forEach((hint, i) => {
      body.appendChild(hintItem(i + 1, hint));
    });
  }

  container.appendChild(body);
}

function section(label: string): HTMLElement {
  return el('h4', { className: 'problem__label', text: label });
}

function hintItem(num: number, text: string): HTMLElement {
  const item = el('div', { className: 'hint' });
  const head = el('button', { className: 'hint__head', type: 'button', 'aria-expanded': 'false' });
  head.appendChild(el('span', { className: 'hint__num', text: String(num) }));
  head.appendChild(el('span', { text: `Подсказка ${num}` }));
  head.appendChild(el('span', { className: 'hint__chevron', text: '▾' }));
  const body = el('div', { className: 'hint__body', text });
  body.style.display = 'none';
  head.addEventListener('click', () => {
    const open = item.classList.toggle('hint--open');
    body.style.display = open ? 'block' : 'none';
    head.setAttribute('aria-expanded', String(open));
  });
  item.appendChild(head);
  item.appendChild(body);
  return item;
}
