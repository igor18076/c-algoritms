// Кэш текущей сессии (роль, ФИО, группа) после /api/auth/me или логина.
import type { AuthMe, Role } from '../api/types';

let session: AuthMe | null = null;

export function setSession(s: AuthMe | null): void {
  session = s;
}

export function getSession(): AuthMe | null {
  return session;
}

export function currentRole(): Role | null {
  return session?.role ?? null;
}

export function fullName(): string {
  return session?.fullName || '';
}
