'use client';

import { useParams } from 'next/navigation';
import { useEffect, useState } from 'react';
import { AppShell } from '../../../components/app-shell';
import { Cover } from '../../../components/cover';
import { PlayIcon, RadioIcon } from '../../../components/icons';
import { usePlayer } from '../../../components/player';
import { TrackList } from '../../../components/track-list';
import { getArtist, Track } from '../../../lib/api';

function Artist({ id }: { id: string }) {
  const [data, setData] = useState<{ name: string; tracks: Track[] } | null>(null);
  const [error, setError] = useState('');
  const player = usePlayer();

  useEffect(() => {
    getArtist(id)
      .then((r) => setData({ name: r.artist.name, tracks: r.tracks }))
      .catch((e: Error) => setError(e.message));
  }, [id]);

  return (
    <>
      <div className="playlist-hero">
        <Cover seed={id} className="artist-art" />
        <div className="hero-text">
          <p className="notice">Artist</p>
          <h2 className="big gradient-text">{data?.name ?? 'Artist'}</h2>
          {data && (
            <div className="actions">
              <button disabled={!data.tracks.length} onClick={() => player.play(data.tracks[0], data.tracks)}>
                <PlayIcon size={18} /> Play all
              </button>
              <button className="quiet" disabled={!data.tracks.length} onClick={() => player.startRadio(data.tracks[0])}>
                <RadioIcon size={18} /> Radio
              </button>
            </div>
          )}
        </div>
      </div>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      {!data && !error && <div className="skeleton" />}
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
