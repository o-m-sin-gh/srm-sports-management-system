import type { User } from './types';

const BASE = '/api/v1';
type Session = { accessToken: string; user: User };

let accessToken: string | null = null;
let refreshing: Promise<Session | null> | null = null;
let onSessionLost: (() => void) | null = null;

export const setSessionLostHandler = (fn: () => void) => { onSessionLost = fn; };

export class ApiError extends Error {
  constructor(public status: number, public code: string, message: string, public issues: { path: string; message: string }[] = []) {
    super(message);
  }
}

/**
 * Refresh tokens rotate, so two concurrent refreshes would trip the server's
 * reuse detection and sign the user out everywhere. All callers (including
 * React StrictMode's double effect) share one in-flight request.
 */
export function refreshSession(): Promise<Session | null> {
  if (!refreshing) {
    refreshing = (async () => {
      try {
        const res = await fetch(`${BASE}/auth/refresh`, { method: 'POST', credentials: 'include' });
        if (!res.ok) { accessToken = null; return null; }
        const data = (await res.json()) as Session;
        accessToken = data.accessToken;
        return data;
      } catch {
        return null;
      } finally {
        refreshing = null;
      }
    })();
  }
  return refreshing;
}

type Query = Record<string, string | number | undefined | null>;
interface Opts { method?: string; body?: unknown; query?: Query }

function qs(q?: Query) {
  if (!q) return '';
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(q)) if (v !== undefined && v !== null && v !== '') p.set(k, String(v));
  const s = p.toString();
  return s ? `?${s}` : '';
}

export async function api<T = unknown>(path: string, opts: Opts = {}, retry = true): Promise<T> {
  const headers: Record<string, string> = {};
  let body: BodyInit | undefined;
  if (opts.body instanceof FormData) body = opts.body;
  else if (opts.body !== undefined) { headers['Content-Type'] = 'application/json'; body = JSON.stringify(opts.body); }
  if (accessToken) headers.Authorization = `Bearer ${accessToken}`;

  const res = await fetch(BASE + path + qs(opts.query), {
    method: opts.method ?? (body ? 'POST' : 'GET'),
    headers,
    body,
    credentials: 'include',
  });

  if (res.status === 401 && retry && !path.startsWith('/auth/')) {
    if (await refreshSession()) return api<T>(path, opts, false);
    onSessionLost?.();
  }

  const text = res.status === 204 ? '' : await res.text();
  const data = text ? JSON.parse(text) : undefined;
  if (!res.ok) {
    const e = data?.error;
    throw new ApiError(res.status, e?.code ?? 'ERROR', e?.message ?? res.statusText, e?.issues ?? []);
  }
  return data as T;
}

export async function login(email: string, password: string, newPassword?: string): Promise<User> {
  const data = await api<Session>('/auth/login', { body: { email, password, newPassword } });
  accessToken = data.accessToken;
  return data.user;
}

export async function logout() {
  await api('/auth/logout', { method: 'POST' }).catch(() => undefined);
  accessToken = null;
}

/** Signed-URL endpoints return {url}; the file response is an attachment so the page stays put. */
export async function downloadVia(path: string) {
  const { url } = await api<{ url: string }>(path);
  window.location.assign(url);
}

/** Authenticated file download (e.g. CSV export). Retries once after a token refresh. */
export async function downloadFile(path: string, query: Query, fileName: string) {
  const go = () => fetch(BASE + path + qs(query), { headers: accessToken ? { Authorization: `Bearer ${accessToken}` } : {}, credentials: 'include' });
  let res = await go();
  if (res.status === 401 && (await refreshSession())) res = await go();
  if (!res.ok) {
    const d = await res.json().catch(() => null);
    throw new ApiError(res.status, d?.error?.code ?? 'ERROR', d?.error?.message ?? res.statusText);
  }
  const url = URL.createObjectURL(await res.blob());
  const a = document.createElement('a');
  a.href = url; a.download = fileName; a.click();
  URL.revokeObjectURL(url);
}
