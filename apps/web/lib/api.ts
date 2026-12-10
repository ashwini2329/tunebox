export type User = { id: string; email: string; displayName: string };

export type Track = {
  id: string;
  title: string;
  artist: string;
  durationMs: number;
  license: string;
  status: 'PROCESSING' | 'READY' | 'PUBLISHED' | 'REMOVED' | 'FAILED';
  failureReason: string | null;
  mine: boolean;
};

export type TrackPage = { tracks: Track[]; nextCursor: string | null; canUpload: boolean };

export class RequestError extends Error {
  constructor(readonly status: number, message: string) {
    super(message);
  }
}

async function send(path: string, init?: RequestInit): Promise<Response> {
  try {
    return await fetch(`/api/v1${path}`, init);
  } catch {
    throw new RequestError(0, 'Cannot reach the server. Check your connection and try again.');
  }
}

async function parse<T>(res: Response): Promise<T> {
  if (res.status === 204) return undefined as T;
  const body = await res.json().catch(() => null);
  if (!res.ok) throw new RequestError(res.status, body?.error?.message ?? 'Something went wrong. Try again.');
  return body as T;
}

let refreshing: Promise<unknown> | null = null;

/** A request that needs sign-in: renews an expired access token once and retries. */
export async function api<T = void>(path: string, init?: RequestInit): Promise<T> {
  let res = await send(path, init);
  if (res.status === 401) {
    refreshing ??= send('/auth/refresh', { method: 'POST' }).finally(() => (refreshing = null));
    await refreshing;
    // Retry even if refresh failed: another tab may have renewed the cookies first
    res = await send(path, init);
  }
  return parse<T>(res);
}

const json = (data: unknown): RequestInit => ({
  method: 'POST',
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify(data),
});

/** For sign-in and sign-out, where a 401 is an answer rather than an expired token. */
export async function post<T = void>(path: string, data?: unknown): Promise<T> {
  return parse<T>(await send(path, data ? json(data) : { method: 'POST' }));
}

/** Null means signed out. */
export async function currentUser(): Promise<User | null> {
  try {
    return (await api<{ user: User }>('/me')).user;
  } catch (error) {
    if (error instanceof RequestError && error.status === 401) return null;
    throw error;
  }
}

export const listTracks = (cursor?: string) => api<TrackPage>(cursor ? `/tracks?cursor=${cursor}` : '/tracks');

export const uploadTrack = (form: FormData) => api('/tracks', { method: 'POST', body: form });

export const deleteTrack = (id: string) => api(`/tracks/${id}`, { method: 'DELETE' });

export const startPlayback = (trackId: string) =>
  api<{ manifestUrl: string; durationMs: number }>('/playback/sessions', json({ trackId }));

export const formatTime = (seconds: number) => {
  const whole = Math.max(0, Math.floor(seconds || 0));
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, '0')}`;
};
