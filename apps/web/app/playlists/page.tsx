'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { Cover } from '../../components/cover';
import { AppShell } from '../../components/app-shell';
import { NameForm } from '../../components/name-form';
import { createPlaylist, listPlaylists, PlaylistSummary } from '../../lib/api';

function Playlists() {
  const [playlists, setPlaylists] = useState<PlaylistSummary[] | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    listPlaylists()
      .then(setPlaylists)
      .catch((e: Error) => setError(e.message));
  }, []);

  async function create(title: string) {
    try {
      const created = await createPlaylist(title);
      setPlaylists((now) => [created, ...(now ?? [])]);
      setError('');
    } catch (e) {
      setError((e as Error).message);
    }
  }

  return (
    <>
      <h2>Playlists</h2>
      <NameForm label="New playlist name" button="Create" onSubmit={create} />
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      {!playlists && !error && <div className="skeleton" />}
      {playlists?.length === 0 && (
        <div className="empty">
          <Cover seed="playlists" />
          <h3>No playlists yet</h3>
          <p>Name one above, then add tracks from the menu on any song.</p>
        </div>
      )}
      <ul>
        {playlists?.map((p) => (
          <li key={p.id}>
            <Link className="playlist" href={`/playlists/${p.id}`}>
              <Cover seed={p.id} />
              <strong>{p.title}</strong>
              <span>
                {p.trackCount} {p.trackCount === 1 ? 'track' : 'tracks'}
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </>
  );
}

export default function PlaylistsPage() {
  return (
    <AppShell>
      <Playlists />
    </AppShell>
  );
}
