// Модальные окна (диалоги).
import { el } from './utils';

export interface ModalOptions {
  title: string;
  content: HTMLElement | string;
  size?: 'sm' | 'md' | 'lg' | 'xl';
  closable?: boolean;
  actions?: ModalAction[];
  onClose?: () => void;
}

export interface ModalAction {
  label: string;
  kind?: 'primary' | 'secondary' | 'danger' | 'ghost';
  onClick: (close: () => void) => void | Promise<void>;
  disabled?: boolean;
}

let activeModal: HTMLElement | null = null;

export function openModal(options: ModalOptions): () => void {
  closeModal();

  const overlay = el('div', { className: 'modal-overlay' });
  const dialog = el('div', {
    className: `modal modal--${options.size ?? 'md'}`,
    role: 'dialog',
    'aria-modal': 'true',
    'aria-label': options.title,
  });

  const header = el('div', { className: 'modal__header' });
  header.appendChild(el('h2', { className: 'modal__title', text: options.title }));
  if (options.closable !== false) {
    const close = el('button', {
      className: 'modal__close',
      'aria-label': 'Закрыть',
      text: '✕',
    });
    close.addEventListener('click', closeModal);
    header.appendChild(close);
  }
  dialog.appendChild(header);

  const body = el('div', { className: 'modal__body' });
  if (typeof options.content === 'string') body.innerHTML = options.content;
  else body.appendChild(options.content);
  dialog.appendChild(body);

  if (options.actions && options.actions.length) {
    const footer = el('div', { className: 'modal__footer' });
    for (const action of options.actions) {
      const btn = el('button', {
        className: `btn btn--${action.kind ?? 'secondary'}`,
        text: action.label,
      });
      if (action.disabled) btn.disabled = true;
      btn.addEventListener('click', () => {
        const result = action.onClick(closeModal);
        if (result && typeof (result as Promise<void>).then === 'function') {
          btn.disabled = true;
        }
      });
      footer.appendChild(btn);
    }
    dialog.appendChild(footer);
  }

  overlay.appendChild(dialog);
  overlay.addEventListener('mousedown', (e) => {
    if (e.target === overlay && options.closable !== false) closeModal();
  });
  document.body.appendChild(overlay);
  activeModal = overlay;

  requestAnimationFrame(() => overlay.classList.add('modal-overlay--visible'));
  document.addEventListener('keydown', onKeydown);

  return closeModal;
}

function onKeydown(e: KeyboardEvent): void {
  if (e.key === 'Escape') {
    closeModal();
    e.stopPropagation();
  }
}

export function closeModal(): void {
  if (activeModal) {
    const overlay = activeModal;
    activeModal = null;
    overlay.classList.remove('modal-overlay--visible');
    document.removeEventListener('keydown', onKeydown);
    overlay.addEventListener('transitionend', () => overlay.remove(), { once: true });
    setTimeout(() => overlay.remove(), 300);
  }
}

export function confirmModal(title: string, message: string, confirmLabel = 'Подтвердить', kind: ModalAction['kind'] = 'primary'): Promise<boolean> {
  return new Promise((resolve) => {
    let settled = false;
    openModal({
      title,
      content: el('p', { className: 'modal__text', text: message }),
      actions: [
        {
          label: 'Отмена',
          kind: 'ghost',
          onClick: (close) => {
            if (!settled) {
              settled = true;
              resolve(false);
            }
            close();
          },
        },
        {
          label: confirmLabel,
          kind,
          onClick: (close) => {
            if (!settled) {
              settled = true;
              resolve(true);
            }
            close();
          },
        },
      ],
    });
  });
}
