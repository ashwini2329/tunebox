'use client';

import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import { deleteTrack, formatTime, listTracks, post, Track, TrackPage, User } from '../lib/api';
import { usePlayer } from './player';

export function Library({ user, onSignOut }: { user: User; onSignOut: () => void }) {
  const player = usePlayer();
  const [page, setPage] = useState<TrackPage | null>(null);
  const [error, setError] = useState('');
  // Which track is waiting for a second click to confirm deletion
  const [confirming, setConfirming] = useState<string | null>(null);

  const reload = useCallback(
    () =>
      listTracks()
        .then((next) => {
          setPage(next);
          setError('');
        })
        .catch((e: Error) => setError(e.message)),
    [],
  );

  // Also runs when a track in the list turns out to be gone
  useEffect(() => {
    void reload();
  }, [reload, player.missingId]);

  const processing = page?.tracks.some((t) => t.status === 'PROCESSING');
  useEffect(() => {
    if (!processing) return;
    const timer = setInterval(reload, 2000);
    return () => clearInterval(timer);
  }, [processing, reload]);

  async function loadMore() {
    try {
      const next = await listTracks(page!.nextCursor!);
      setPage({ ...next, tracks: [...page!.tracks, ...next.tracks] });
    } catch (e) {
      setError((e as Error).message);
    }
  }

  async function remove(track: Track) {
    if (confirming !== track.id) return setConfirming(track.id);
    try {
      await deleteTrack(track.id);
      if (player.current?.id === track.id) player.stop();
      await reload();
    } catch (e) {
      setError((e as Error).message);
    }
  }

  async function signOut() {
    try {
      await post('/auth/logout');
      player.stop();
      onSignOut();
    } catch (e) {
      setError((e as Error).message);
    }
  }

  const playable = page?.tracks.filter((t) => t.status === 'PUBLISHED') ?? [];

  return (
    <div className="library">
      <header>
        <div>
          <h1>Tunebox</h1>
          <p>Signed in as {user.displayName}</p>
        </div>
        <div className="actions">
          {page?.canUpload && (
            <Link className="button" href="/upload">
              Upload
            </Link>
          )}
          <button className="quiet" onClick={signOut}>
            Sign out
          </button>
        </div>
      </header>

      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      {!page && !error && <p>Loading…</p>}
      {page?.tracks.length === 0 && <p>No tracks yet. Upload one to start listening.</p>}

      <ul>
        {page?.tracks.map((track) => (
          <li key={track.id} aria-current={player.current?.id === track.id}>
            <button
              className="track"
              disabled={track.status !== 'PUBLISHED'}
              onClick={() => player.play(track, playable)}
            >
              <span aria-hidden>{player.current?.id === track.id && player.playing ? '⏸' : '▶'}</span>
              <span className="meta">
                <strong>{track.title}</strong>
                <span>
                  {track.status === 'PROCESSING'
                    ? 'Processing…'
                    : track.status === 'FAILED'
                      ? `Failed: ${track.failureReason}`
                      : track.artist}
                </span>
              </span>
              <span>{track.status === 'PUBLISHED' ? formatTime(track.durationMs / 1000) : ''}</span>
            </button>
            {track.mine && (
              <button className="quiet" onClick={() => remove(track)} onBlur={() => setConfirming(null)}>
                {confirming === track.id ? 'Confirm' : 'Delete'}
              </button>
            )}
          </li>
        ))}
      </ul>
      {page?.nextCursor && (
        <button className="quiet" onClick={loadMore}>
          Load more
        </button>
      )}
    </div>
  );
}
