// Точка входа SPA: инициализация темы, роутера и маршрутов.
import './styles/main.css';
import './styles/ux.css';
import './styles/teacher.css';
import { api } from './api/api';
import { setSession } from './core/session';
import { initRouter, navigate, registerRoute, setNotFound, startRouter } from './core/router';
import { initTheme, syncThemeButtons } from './core/theme';
import { el } from './core/utils';
import { renderLogin } from './views/login';
import { renderStudent } from './views/student';
import { renderTeacher } from './views/teacher';

function boot(): void {
  const app = document.getElementById('app');
  if (!app) return;

  initTheme();

  // Корневой маршрут — перенаправление по роли.
  registerRoute('/', async () => {
    try {
      const me = await api.me();
      if (me.role) {
        setSession(me);
        navigate(me.role === 'Teacher' ? '/teacher' : '/student');
        return;
      }
    } catch {
      /* сервер недоступен — покажем вход */
    }
    navigate('/login');
  });

  registerRoute('/login', (ctx) => renderLogin(ctx.root));
  registerRoute('/student', (ctx) => renderStudent(ctx.root, ctx.params));
  registerRoute('/student/:slug', (ctx) => renderStudent(ctx.root, ctx.params));
  registerRoute('/teacher', (ctx) => renderTeacher(ctx.root));

  setNotFound(async (ctx) => {
    ctx.root.appendChild(
      el('div', { className: 'state' }, [
        el('div', { className: 'state__icon', text: '🧭' }),
        el('div', { className: 'state__title', text: 'Страница не найдена' }),
        el('button', { className: 'btn btn--primary', text: 'На главную' }),
      ]),
    );
    const btn = ctx.root.querySelector('button');
    btn?.addEventListener('click', () => navigate('/'));
  });

  initRouter(app);
  startRouter();

  // Синхронизация иконок темы после первой отрисовки.
  requestAnimationFrame(() => syncThemeButtons());
}

boot();
