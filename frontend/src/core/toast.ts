// Лёгкие всплывающие уведомления (toast).
import { el, clear } from './utils';

export type ToastKind = 'info' | 'success' | 'error' | 'warning';

const ICONS: Record<ToastKind, string> = {
  info: 'ℹ️',
  success: '✅',
  error: '⛔',
  warning: '⚠️',
};

let container: HTMLElement | null = null;

function ensureContainer(): HTMLElement {
  if (container && container.isConnected) return container;
  container = el('div', { className: 'toast-container', role: 'status', 'aria-live': 'polite' });
  document.body.appendChild(container);
  return container;
}

export function toast(message: string, kind: ToastKind = 'info', durationMs = 4000): void {
  const host = ensureContainer();
  const item = el('div', { className: `toast toast--${kind}` });
  item.appendChild(el('span', { className: 'toast__icon', text: ICONS[kind] }));
  item.appendChild(el('span', { className: 'toast__text', text: message }));
  const closeBtn = el('button', { className: 'toast__close', 'aria-label': 'Закрыть', text: '✕' });
  closeBtn.addEventListener('click', () => dismiss(item));
  item.appendChild(closeBtn);

  host.appendChild(item);
  // Ограничиваем количество одновременных уведомлений.
  while (host.childElementCount > 5) host.firstElementChild?.remove();

  requestAnimationFrame(() => item.classList.add('toast--visible'));
  if (durationMs > 0) {
    setTimeout(() => dismiss(item), durationMs);
  }
}

function dismiss(item: HTMLElement): void {
  item.classList.remove('toast--visible');
  item.classList.add('toast--leaving');
  item.addEventListener('transitionend', () => item.remove(), { once: true });
  setTimeout(() => item.remove(), 500);
}

export function toastFromError(err: unknown): void {
  const message = err instanceof Error ? err.message : 'Произошла ошибка. Попробуйте ещё раз.';
  toast(message, 'error');
}

export { clear };
