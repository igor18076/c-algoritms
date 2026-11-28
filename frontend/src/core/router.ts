// Простой hash-роутер. Каждый маршрут — функция, отрисовывающая view в контейнер.
import { clear } from './utils';

export interface RouteContext {
  params: Record<string, string>;
  root: HTMLElement;
}

export type RouteHandler = (ctx: RouteContext) => void | Promise<void>;

interface Route {
  pattern: string;
  handler: RouteHandler;
}

const routes: Route[] = [];
let notFoundHandler: RouteHandler | null = null;
let rootEl: HTMLElement;
let currentPath: string | null = null;
let cleanupFn: (() => void) | null = null;

// View регистрирует функцию очистки (снятие слушателей, dispose редактора/таймеров).
export function setViewCleanup(fn: (() => void) | null): void {
  cleanupFn = fn;
}

export function initRouter(root: HTMLElement): void {
  rootEl = root;
  window.addEventListener('hashchange', () => void dispatch());
}

export function registerRoute(pattern: string, handler: RouteHandler): void {
  routes.push({ pattern, handler });
}

export function setNotFound(handler: RouteHandler): void {
  notFoundHandler = handler;
}

export function navigate(path: string): void {
  if (!path.startsWith('#')) path = '#' + path;
  if (window.location.hash === path) {
    // Принудительно перерисовать тот же маршрут.
    void dispatch();
    return;
  }
  window.location.hash = path;
}

export function currentRoute(): string {
  return window.location.hash.replace(/^#/, '') || '/';
}

function parseHash(): { path: string; query: URLSearchParams } {
  const raw = window.location.hash.replace(/^#/, '') || '/';
  const [pathPart, queryPart = ''] = raw.split('?');
  return { path: pathPart || '/', query: new URLSearchParams(queryPart) };
}

async function dispatch(): Promise<void> {
  const { path } = parseHash();
  currentPath = path;

  // Вызываем очистку предыдущего view (снятие слушателей, dispose редактора).
  if (cleanupFn) {
    const fn = cleanupFn;
    cleanupFn = null;
    try {
      fn();
    } catch {
      /* ignore */
    }
  }

  // Сначала очищаем контейнер, чтобы не было наложения при асинхронных переходах.
  clear(rootEl);

  for (const route of routes) {
    const match = matchRoute(route.pattern, path);
    if (match) {
      await route.handler({ params: match, root: rootEl });
      return;
    }
  }

  if (notFoundHandler) {
    await notFoundHandler({ params: {}, root: rootEl });
  }
}

function matchRoute(pattern: string, path: string): Record<string, string> | null {
  const patternParts = pattern.split('/').filter(Boolean);
  const pathParts = path.split('/').filter(Boolean);
  if (patternParts.length !== pathParts.length) return null;
  const params: Record<string, string> = {};
  for (let i = 0; i < patternParts.length; i++) {
    const p = patternParts[i];
    const v = pathParts[i];
    if (p.startsWith(':')) {
      params[p.slice(1)] = decodeURIComponent(v);
    } else if (p !== v) {
      return null;
    }
  }
  return params;
}

export function startRouter(): void {
  void dispatch();
}

export { currentPath };
