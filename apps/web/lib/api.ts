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
  liked: boolean;
  plays: number;
};

export type PlaylistSummary = { id: string; title: string; version: number; trackCount: number };
export type PlaylistItem = { id: string; track: Track };
export type Playlist = { id: string; title: string; version: number; items: PlaylistItem[] };
export type PlaylistEdit =
  | { op: 'add'; trackId: string }
  | { op: 'remove'; itemId: string }
  | { op: 'move'; itemId: string; toIndex: number };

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

const json = (data: unknown, method = 'POST'): RequestInit => ({
  method,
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

export const likedTracks = () => api<{ tracks: Track[] }>('/me/library/tracks').then((r) => r.tracks);

export const setLiked = (id: string, liked: boolean) =>
  api(`/me/library/tracks/${id}`, { method: liked ? 'PUT' : 'DELETE' });

export const recentTracks = () => api<{ tracks: Track[] }>('/me/history').then((r) => r.tracks);

export const loadQueue = () => api<{ tracks: Track[]; currentIndex: number }>('/me/queue');

export const saveQueue = (trackIds: string[], currentIndex: number) =>
  api('/me/queue', json({ trackIds, currentIndex }, 'PUT'));

export const listPlaylists = () => api<{ playlists: PlaylistSummary[] }>('/playlists').then((r) => r.playlists);

export const createPlaylist = (title: string) =>
  api<{ playlist: PlaylistSummary }>('/playlists', json({ title })).then((r) => r.playlist);

export const getPlaylist = (id: string) => api<{ playlist: Playlist }>(`/playlists/${id}`).then((r) => r.playlist);

export const renamePlaylist = (id: string, title: string) => api(`/playlists/${id}`, json({ title }, 'PATCH'));

export const deletePlaylist = (id: string) => api(`/playlists/${id}`, { method: 'DELETE' });

export const editPlaylist = (id: string, version: number, edit: PlaylistEdit) =>
  api<{ playlist: Playlist }>(`/playlists/${id}/items`, json({ ...edit, version }, 'PATCH')).then((r) => r.playlist);

export type SearchType = 'tracks' | 'artists' | 'playlists';
export type SearchResults = {
  tracks: Track[];
  artists: { id: string; name: string; trackCount: number }[];
  playlists: { id: string; title: string; trackCount: number }[];
};

export const search = (q: string, types: SearchType[]) =>
  api<SearchResults>(`/search?q=${encodeURIComponent(q)}&types=${types.join(',')}`);

export const suggest = (q: string) =>
  api<{ suggestions: string[] }>(`/search/suggest?q=${encodeURIComponent(q)}`).then((r) => r.suggestions);

export const getArtist = (id: string) =>
  api<{ artist: { id: string; name: string }; tracks: Track[] }>(`/artists/${id}`);

export type HomeSection = { id: string; title: string; tracks: Track[] };

export const getHome = () => api<{ sections: HomeSection[] }>('/home').then((r) => r.sections);

/** More tracks for a radio started from `seed`, leaving out what is already queued. */
export const getRadio = (seed: string, exclude: string[]) =>
  api<{ tracks: Track[] }>(`/radio?seed=${seed}&exclude=${exclude.slice(-200).join(',')}`).then((r) => r.tracks);

export const formatTime = (seconds: number) => {
  const whole = Math.max(0, Math.floor(seconds || 0));
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, '0')}`;
};
