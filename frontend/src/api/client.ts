// Обёртка над fetch: единый формат ошибок, credentials same-origin, JSON по умолчанию.

export class ApiError extends Error {
  status: number;
  payload: unknown;

  constructor(status: number, message: string, payload?: unknown) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.payload = payload;
  }
}

export async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const opts: RequestInit = {
    credentials: 'same-origin',
    ...init,
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json',
      ...(init?.headers ?? {}),
    },
  };

  let res: Response;
  try {
    res = await fetch(path, opts);
  } catch (err) {
    throw new ApiError(0, 'Нет соединения с сервером. Проверьте, что приложение запущено.', err);
  }

  // 204 No Content — возвращаем null.
  if (res.status === 204) {
    return null as T;
  }

  const text = await res.text();
  let data: unknown = null;
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = text;
    }
  }

  if (!res.ok) {
    const message =
      data && typeof data === 'object' && 'error' in (data as Record<string, unknown>)
        ? String((data as Record<string, unknown>).error)
        : res.status >= 500
          ? `Ошибка сервера (${res.status})`
          : `Ошибка запроса (${res.status})`;
    throw new ApiError(res.status, message, data);
  }

  return data as T;
}

export function postJson<T>(path: string, body: unknown): Promise<T> {
  return request<T>(path, { method: 'POST', body: JSON.stringify(body) });
}

export function getJson<T>(path: string): Promise<T> {
  return request<T>(path, { method: 'GET' });
}
