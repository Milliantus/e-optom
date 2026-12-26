import type { AuthUserDto, InvitationDto, UserRoleDto } from '../types/ai';

// Session token is held strictly in JS memory (never localStorage or sessionStorage).
let inMemoryToken: string | null = null;
let onUnauthorizedHandler: (() => void) | null = null;

export function setSessionToken(token: string | null): void {
  inMemoryToken = token && token.trim() ? token.trim() : null;
}

export function getSessionToken(): string | null {
  return inMemoryToken;
}

export function setUnauthorizedHandler(handler: (() => void) | null): void {
  onUnauthorizedHandler = handler;
}

export async function authFetch(input: string, init: RequestInit = {}): Promise<Response> {
  const headers = new Headers(init.headers);
  if (inMemoryToken) {
    headers.set('Authorization', `Bearer ${inMemoryToken}`);
  }
  const res = await fetch(input, { ...init, headers });
  if (res.status === 401 && inMemoryToken && onUnauthorizedHandler) {
    inMemoryToken = null;
    onUnauthorizedHandler();
  }
  return res;
}

export interface AuthStatusPayload {
  hasOwner: boolean;
  requiresSetupToken: boolean;
}

export async function fetchAuthStatus(): Promise<AuthStatusPayload> {
  const res = await fetch('/api/auth/status');
  if (!res.ok) throw new Error('Не удалось проверить статус инициализации сервера.');
  return res.json();
}

export async function setupOwner(params: {
  name: string;
  email: string;
  password: string;
  companyName?: string;
  setupToken?: string;
}): Promise<{ user: AuthUserDto; token: string }> {
  const res = await fetch('/api/auth/setup-owner', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(params),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(typeof data.error === 'string' ? data.error : `Ошибка инициализации (${res.status}).`);
  }
  setSessionToken(data.token);
  return data;
}

export async function login(params: {
  email: string;
  password: string;
}): Promise<{ user: AuthUserDto; token: string }> {
  const res = await fetch('/api/auth/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(params),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(typeof data.error === 'string' ? data.error : `Ошибка входа (${res.status}).`);
  }
  setSessionToken(data.token);
  return data;
}

export async function acceptInvite(params: {
  inviteToken: string;
  name: string;
  password: string;
}): Promise<{ user: AuthUserDto; token: string }> {
  const res = await fetch('/api/auth/accept-invite', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(params),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(typeof data.error === 'string' ? data.error : `Ошибка принятия приглашения (${res.status}).`);
  }
  setSessionToken(data.token);
  return data;
}

export async function logout(): Promise<void> {
  if (inMemoryToken) {
    await authFetch('/api/auth/logout', { method: 'POST' }).catch(() => undefined);
  }
  setSessionToken(null);
}

export async function fetchUsers(): Promise<AuthUserDto[]> {
  const res = await authFetch('/api/users');
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(typeof data.error === 'string' ? data.error : 'Не удалось загрузить пользователей.');
  return data.users as AuthUserDto[];
}

export async function updateUserRole(userId: string, role: Exclude<UserRoleDto, 'owner'>): Promise<AuthUserDto> {
  const res = await authFetch(`/api/users/${encodeURIComponent(userId)}/role`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ role }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(typeof data.error === 'string' ? data.error : 'Не удалось изменить роль.');
  return data.user as AuthUserDto;
}

export async function revokeUserSessions(userId: string): Promise<number> {
  const res = await authFetch(`/api/users/${encodeURIComponent(userId)}/revoke-sessions`, { method: 'POST' });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(typeof data.error === 'string' ? data.error : 'Не удалось отозвать сессии.');
  return Number(data.revokedCount ?? 0);
}

export async function fetchInvitations(): Promise<InvitationDto[]> {
  const res = await authFetch('/api/invitations');
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(typeof data.error === 'string' ? data.error : 'Не удалось загрузить приглашения.');
  return data.invitations as InvitationDto[];
}

export async function createInvitation(params: {
  email: string;
  role: Exclude<UserRoleDto, 'owner'>;
}): Promise<{ inviteToken: string; invitation: InvitationDto }> {
  const res = await authFetch('/api/invitations', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(params),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(typeof data.error === 'string' ? data.error : 'Не удалось создать приглашение.');
  return data;
}
