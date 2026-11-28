// Интерактивное знакомство (onboarding) — последовательность подсказок-тултипов.
import { el } from './utils';

export interface OnboardingStep {
  /** CSS-селектор целевого элемента. */
  target: string;
  title: string;
  text: string;
}

const STORAGE_KEY = 'algolab.onboarding';

let current: HTMLElement | null = null;
let active = false;

export function onboardingSeen(scope: string): boolean {
  try {
    const seen = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '{}') as Record<string, boolean>;
    return !!seen[scope];
  } catch {
    return false;
  }
}

export function markOnboardingSeen(scope: string): void {
  try {
    const seen = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '{}') as Record<string, boolean>;
    seen[scope] = true;
    localStorage.setItem(STORAGE_KEY, JSON.stringify(seen));
  } catch {
    /* ignore */
  }
}

export function startOnboarding(scope: string, steps: OnboardingStep[]): void {
  if (active) dismissTipOnly();
  if (onboardingSeen(scope) || steps.length === 0) return;

  // Дожидаемся, пока DOM отрисуется и целевые элементы появятся.
  const delay = (ms: number) => new Promise((r) => setTimeout(r, ms));

  void (async () => {
    // Проверяем, что хотя бы первый таргет существует (иначе пропускаем).
    let attempts = 0;
    while (attempts < 20 && !document.querySelector(steps[0].target)) {
      await delay(150);
      attempts++;
    }
    if (!document.querySelector(steps[0].target)) return;

    let index = 0;
    active = true;

    const show = (i: number) => {
      const step = steps[i];
      if (!step) return dismiss();
      const target = document.querySelector<HTMLElement>(step.target);
      if (!target) return dismiss();

      dismissTipOnly();
      const tip = el('div', { className: 'onboard-tip', role: 'dialog', 'aria-label': step.title });
      const head = el('div', { className: 'onboard-tip__head' });
      head.appendChild(el('span', { className: 'onboard-tip__step', text: `Шаг ${i + 1} из ${steps.length}` }));
      const skip = el('button', { className: 'onboard-tip__close', type: 'button', text: 'Пропустить' });
      skip.addEventListener('click', finish);
      head.appendChild(skip);
      tip.appendChild(head);
      tip.appendChild(el('h4', { className: 'onboard-tip__title', text: step.title }));
      tip.appendChild(el('p', { className: 'onboard-tip__text', text: step.text }));

      const nav = el('div', { className: 'onboard-tip__nav' });
      if (i > 0) {
        const back = el('button', { className: 'btn btn--ghost btn--sm', text: '← Назад', type: 'button' });
        back.addEventListener('click', () => show(i - 1));
        nav.appendChild(back);
      }
      const next = el('button', {
        className: 'btn btn--primary btn--sm',
        text: i === steps.length - 1 ? 'Готово' : 'Далее →',
        type: 'button',
      });
      next.addEventListener('click', () => (i === steps.length - 1 ? finish() : show(i + 1)));
      nav.appendChild(next);
      tip.appendChild(nav);

      document.body.appendChild(tip);
      current = tip;
      positionTip(tip);
      target.setAttribute('data-onboard-active', 'true');
    };

    const dismiss = () => {
      dismissTipOnly();
      active = false;
      markOnboardingSeen(scope);
      document.querySelectorAll('[data-onboard-active]').forEach((n) => n.removeAttribute('data-onboard-active'));
    };

    const finish = () => dismiss();

    show(0);
  })();
}

function dismissTipOnly(): void {
  if (current) {
    current.remove();
    current = null;
  }
}

function positionTip(tip: HTMLElement): void {
  // Тултип знакомства не должен перекрывать кнопки действий, поэтому
  // размещаем его по центру над нижней панелью результатов.
  const bottomPane = document.querySelector<HTMLElement>('.workspace__bottom');
  const bottomOffset = bottomPane ? bottomPane.getBoundingClientRect().height + 24 : 24;
  tip.style.left = '50%';
  tip.style.bottom = `${Math.max(16, bottomOffset)}px`;
  tip.style.top = 'auto';
  tip.style.transform = 'translateX(-50%)';
  tip.style.maxWidth = 'min(360px, calc(100vw - 32px))';
}

export { active as onboardingActive };
