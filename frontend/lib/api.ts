import { API_BASE } from './apiBase';

/** JSON request to the GeoClass server. Throws an Error with a readable message when it fails. */
export async function api<T>(path: string, options: { method?: string; body?: unknown; headers?: Record<string, string>; signal?: AbortSignal } = {}): Promise<T> {
  const { body, headers, method = body === undefined ? 'GET' : 'POST', signal } = options;
  const res = await fetch(`${API_BASE}${path}`, {
    method,
    signal,
    headers: { ...(body === undefined ? {} : { 'Content-Type': 'application/json' }), ...headers },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const data = await res.json().catch(() => null);
  if (!res.ok) {
    const detail = data?.detail;
    // Validation errors arrive as a list of {msg}
    const message = Array.isArray(detail) ? detail.map((d) => String(d.msg ?? d).replace(/^Value error, /, '')).join(' ') : detail;
    throw new Error(message || `The server answered with an error (${res.status}).`);
  }
  return data as T;
}

const KEY = 'geoclass_monitor_key';

/** There are no accounts, so a random key kept in this browser ties monitored areas and saved projects to their owner. */
export function browserKey(create: boolean): string | null {
  try {
    const found = localStorage.getItem(KEY);
    if (found || !create) return found;
    const key = Array.from(crypto.getRandomValues(new Uint8Array(24)), (b) => b.toString(16).padStart(2, '0')).join('');
    localStorage.setItem(KEY, key);
    return key;
  } catch {
    return null;
  }
}

/** A request for things that belong to this browser. */
export async function ownerApi<T>(path: string, method = 'GET', body?: unknown): Promise<T> {
  const key = browserKey(true);
  if (!key) throw new Error('This browser is blocking storage, which GeoClass needs to know which saved work is yours.');
  return api<T>(path, { method, body, headers: { 'X-GeoClass-Key': key } });
}
