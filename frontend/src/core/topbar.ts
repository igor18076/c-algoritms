// Общая верхняя панель (бренд, заголовок, переключатель темы, пользователь, выход).
import { api } from '../api/api';
import type { AuthMe } from '../api/types';
import { navigate } from './router';
import { getSession } from './session';
import { toggleTheme } from './theme';
import { el } from './utils';

export interface TopbarOptions {
  title: string;
  subtitle?: string;
  onHome?: () => void;
  extra?: HTMLElement[];
}

export function buildTopbar(opts: TopbarOptions): { bar: HTMLElement; setTitle: (t: string) => void } {
  const bar = el('div', { className: 'topbar' });

  const brand = el('button', {
    className: 'brand',
    title: 'AlgoLab — на главную',
    'aria-label': 'AlgoLab',
  });
  brand.style.background = 'none';
  brand.style.border = 'none';
  brand.style.padding = '0';
  brand.appendChild(el('span', { className: 'brand__logo', text: 'A' }));
  brand.appendChild(el('span', { text: 'AlgoLab' }));
  brand.addEventListener('click', () => {
    if (opts.onHome) opts.onHome();
  });
  bar.appendChild(brand);

  const titleWrap = el('div', { className: 'topbar__title' });
  const titleEl = el('span', { className: 'topbar__title-text', text: opts.title });
  titleWrap.appendChild(titleEl);
  if (opts.subtitle) {
    titleWrap.appendChild(el('span', { className: 'badge', text: opts.subtitle }));
  }
  bar.appendChild(titleWrap);

  const actions = el('div', { className: 'topbar__actions' });
  if (opts.extra) {
    for (const e of opts.extra) actions.appendChild(e);
  }

  const themeBtn = el('button', {
    className: 'btn btn--ghost btn--icon',
    'data-theme-toggle': 'true',
    'aria-label': 'Переключить тему',
  });
  themeBtn.innerHTML = '🌙';
  themeBtn.addEventListener('click', () => toggleTheme());
  actions.appendChild(themeBtn);

  const session = getSession();
  if (session?.fullName) {
    const chip = el('div', { className: 'user-chip' });
    const initials = session.fullName
      .split(/\s+/)
      .slice(0, 2)
      .map((s) => s[0])
      .join('')
      .toUpperCase();
    chip.appendChild(el('span', { className: 'user-chip__avatar', text: initials || '?' }));
    chip.appendChild(el('span', { className: 'user-chip__name', text: session.fullName }));
    chip.title = `${session.fullName}${session.groupName ? ' · ' + session.groupName : ''}`;
    actions.appendChild(chip);
  }

  const logoutBtn = el('button', {
    className: 'btn btn--ghost btn--icon',
    'aria-label': 'Выйти',
    title: 'Выйти',
  });
  logoutBtn.innerHTML = '⎋';
  logoutBtn.addEventListener('click', async () => {
    try {
      await api.logout();
    } catch {
      /* ignore */
    }
    navigate('/login');
  });
  actions.appendChild(logoutBtn);

  bar.appendChild(actions);

  return {
    bar,
    setTitle: (t: string) => {
      titleEl.textContent = t;
    },
  };
}
