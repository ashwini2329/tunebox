'use client';

import { useCallback, useEffect, useState } from 'react';
import type { Track } from '../lib/api';
import { usePlayer } from './player';
import { TrackList } from './track-list';

/** A server-kept list of tracks: liked songs and recently played. */
export function SavedTracks({ heading, empty, fetch }: { heading: string; empty: string; fetch: () => Promise<Track[]> }) {
  const { missingId } = usePlayer();
  const [tracks, setTracks] = useState<Track[] | null>(null);
  const [error, setError] = useState('');

  const reload = useCallback(
    () =>
      fetch()
        .then(setTracks)
        .catch((e: Error) => setError(e.message)),
    [fetch],
  );

  useEffect(() => {
    void reload();
  }, [reload, missingId]);

  return (
    <>
      <h2>{heading}</h2>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      {!tracks && !error && <p>Loading…</p>}
      {tracks?.length === 0 && <p>{empty}</p>}
      <TrackList
        rows={tracks?.map((track) => ({ key: track.id, track })) ?? []}
        onError={setError}
        onLiked={reload}
      />
    </>
  );
}
