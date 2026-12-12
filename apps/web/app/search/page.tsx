'use client';

import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { Suspense, useEffect, useState } from 'react';
import { Cover } from '../../components/cover';
import { AppShell } from '../../components/app-shell';
import { usePlayer } from '../../components/player';
import { TrackList } from '../../components/track-list';
import { search, SearchResults, SearchType } from '../../lib/api';

const FILTERS: { value: SearchType | 'all'; label: string }[] = [
  { value: 'all', label: 'All' },
  { value: 'tracks', label: 'Tracks' },
  { value: 'artists', label: 'Artists' },
  { value: 'playlists', label: 'Playlists' },
];

function Results() {
  const params = useSearchParams();
  const q = (params.get('q') ?? '').trim();
  const filter = FILTERS.find((f) => f.value === params.get('type'))?.value ?? 'all';
  const { missingId } = usePlayer();
  // `key` records which query the results belong to, so that stale ones are never shown
  const [state, setState] = useState<{ key: string; results?: SearchResults; error?: string }>({ key: '' });
  const key = `${q}|${filter}|${missingId}`;

  useEffect(() => {
    if (q.length < 2) return;
    let current = true;
    search(q, filter === 'all' ? ['tracks', 'artists', 'playlists'] : [filter])
      .then((results) => current && setState({ key, results }))
      .catch((e: Error) => current && setState({ key, error: e.message }));
    return () => {
      current = false;
    };
  }, [q, filter, key]);

  const { results, error } = state.key === key ? state : { results: undefined, error: undefined };
  const empty = results && !results.tracks.length && !results.artists.length && !results.playlists.length;

  return (
    <>
      <h2>{q ? `Results for “${q}”` : 'Search'}</h2>
      {q.length < 2 && <p>Type at least two letters. Small spelling mistakes are fine.</p>}
      {q.length >= 2 && (
        <nav aria-label="Result type">
          {FILTERS.map((f) => (
            <Link
              key={f.value}
              href={`/search?q=${encodeURIComponent(q)}${f.value === 'all' ? '' : `&type=${f.value}`}`}
              aria-current={filter === f.value ? 'page' : undefined}
            >
              {f.label}
            </Link>
          ))}
        </nav>
      )}
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      {q.length >= 2 && !results && !error && <div className="skeleton" />}
      {empty && (
        <div className="empty">
          <Cover seed={q} />
          <h3>Nothing found for “{q}”</h3>
          <p>Try fewer or different words.</p>
        </div>
      )}

      {!!results?.tracks.length && (
        <>
          <h3>Tracks</h3>
          <TrackList rows={results.tracks.map((track) => ({ key: track.id, track }))} onError={() => undefined} />
        </>
      )}
      {!!results?.artists.length && (
        <>
          <h3>Artists</h3>
          <ul>
            {results.artists.map((a) => (
              <li key={a.id}>
                <Link className="playlist" href={`/artists/${a.id}`}>
                  <Cover seed={a.id} className="round" />
                  <strong>{a.name}</strong>
                  <span>
                    {a.trackCount} {a.trackCount === 1 ? 'track' : 'tracks'}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </>
      )}
      {!!results?.playlists.length && (
        <>
          <h3>Your playlists</h3>
          <ul>
            {results.playlists.map((p) => (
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
      )}
    </>
  );
}

export default function SearchPage() {
  return (
    <AppShell>
      <Suspense fallback={<p>Loading…</p>}>
        <Results />
      </Suspense>
    </AppShell>
  );
}
