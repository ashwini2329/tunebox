'use client';

import { useCallback, useEffect, useState } from 'react';
import { deleteTrack, listTracks, Track, TrackPage } from '../lib/api';
import { Cover } from './cover';
import { usePlayer } from './player';
import { TrackList } from './track-list';

/** Every published track, plus your own uploads while they process. */
export function Library() {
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
    try {
      await deleteTrack(track.id);
      player.forget(track.id);
      await reload();
    } catch (e) {
      setError((e as Error).message);
    }
  }

  return (
    <>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      <h2>Browse everything</h2>
      {!page && !error && <div className="skeleton" />}
      {page?.tracks.length === 0 && (
        <div className="empty">
          <Cover seed="library" />
          <p>No tracks yet. Upload one to start listening.</p>
        </div>
      )}
      <TrackList
        rows={page?.tracks.map((track) => ({ key: track.id, track })) ?? []}
        onError={setError}
        actions={(index, close) => {
          const track = page!.tracks[index];
          if (!track.mine) return null;
          return (
            <button
              className="quiet"
              onClick={() => {
                if (confirming !== track.id) return setConfirming(track.id);
                setConfirming(null);
                close();
                void remove(track);
              }}
            >
              {confirming === track.id ? 'Confirm delete' : 'Delete track'}
            </button>
          );
        }}
      />
      {page?.nextCursor && (
        <button className="quiet" onClick={loadMore}>
          Load more
        </button>
      )}
    </>
  );
}
