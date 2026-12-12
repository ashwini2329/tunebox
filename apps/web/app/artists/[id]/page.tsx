'use client';

import { useParams } from 'next/navigation';
import { useEffect, useState } from 'react';
import { AppShell } from '../../../components/app-shell';
import { TrackList } from '../../../components/track-list';
import { getArtist, Track } from '../../../lib/api';

function Artist({ id }: { id: string }) {
  const [data, setData] = useState<{ name: string; tracks: Track[] } | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    getArtist(id)
      .then((r) => setData({ name: r.artist.name, tracks: r.tracks }))
      .catch((e: Error) => setError(e.message));
  }, [id]);

  return (
    <>
      <h2>{data?.name ?? 'Artist'}</h2>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      {!data && !error && <p>Loading…</p>}
      {data && (
        <TrackList rows={data.tracks.map((track) => ({ key: track.id, track }))} onError={setError} />
      )}
    </>
  );
}

export default function ArtistPage() {
  const { id } = useParams<{ id: string }>();
  return (
    <AppShell>
      <Artist id={id} />
    </AppShell>
  );
}
