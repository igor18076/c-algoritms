// Мелкие утилиты: DOM, форматирование, debounce.

export function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  attrs?: Record<string, string> & { className?: string; text?: string; html?: string },
  children?: (Node | string)[],
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (attrs) {
    for (const [k, v] of Object.entries(attrs)) {
      if (v === undefined || v === null) continue;
      if (k === 'className') node.className = v;
      else if (k === 'text') node.textContent = v;
      else if (k === 'html') node.innerHTML = v;
      else if (k.startsWith('data-')) node.setAttribute(k, v);
      else node.setAttribute(k, v);
    }
  }
  if (children) {
    for (const c of children) {
      if (c == null) continue;
      node.append(c instanceof Node ? c : document.createTextNode(String(c)));
    }
  }
  return node;
}

export function clear(node: HTMLElement): void {
  while (node.firstChild) node.removeChild(node.firstChild);
}

export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function debounce<A extends unknown[]>(fn: (...args: A) => void, waitMs: number): (...args: A) => void {
  let timer: ReturnType<typeof setTimeout> | null = null;
  return (...args: A) => {
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => {
      timer = null;
      fn(...args);
    }, waitMs);
  };
}

export function formatNumber(n: number): string {
  return n.toLocaleString('ru-RU');
}

export function formatTime(ms: number): string {
  if (ms < 1000) return `${ms} мс`;
  if (ms < 60_000) return `${(ms / 1000).toFixed(2)} с`;
  return `${(ms / 60_000).toFixed(1)} мин`;
}

export function formatDate(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString('ru-RU', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function formatJson(value: string | null | undefined): string {
  if (value == null) return '—';
  try {
    const parsed = JSON.parse(value);
    return JSON.stringify(parsed);
  } catch {
    return value;
  }
}

// Вычисляет точную высоту видимой области окна (учитывая мобильные браузеры).
export function viewportHeight(): number {
  return window.innerHeight || document.documentElement.clientHeight;
}

// Нормализует JSON-строку ввода: триммит и валидирует.
export function validateInputJson(raw: string): { ok: boolean; json?: string; error?: string } {
  const trimmed = raw.trim();
  if (!trimmed) return { ok: false, error: 'Введите входные данные.' };
  try {
    const parsed = JSON.parse(trimmed);
    if (!Array.isArray(parsed)) {
      return { ok: false, error: 'Входные данные должны быть JSON-массивом аргументов, например [[5,3,1,4],3].' };
    }
    return { ok: true, json: trimmed };
  } catch (e) {
    return { ok: false, error: `Некорректный JSON: ${(e as Error).message}` };
  }
}
