'use client';

import { useEffect, useState } from 'react';
import { getHome, HomeSection } from '../lib/api';
import { usePlayer } from './player';
import { TrackList } from './track-list';

const HINT: Record<string, string> = {
  'for-you': 'Based on what you play, like and skip.',
  'jump-back': 'Most recent first.',
  trending: 'Most played by everyone in the last 7 days.',
};

/** The signed-in start page. It is rebuilt on every visit, so it follows what you have been listening to. */
export function Home() {
  const { missingId } = usePlayer();
  const [sections, setSections] = useState<HomeSection[] | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    getHome()
      .then(setSections)
      .catch((e: Error) => setError(e.message));
  }, [missingId]);

  return (
    <>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      {!sections && !error && <p>Loading…</p>}
      {sections?.length === 0 && <p>Nothing here yet. Upload a track to get started.</p>}
      {sections?.map((section) => (
        <section key={section.id} aria-labelledby={`home-${section.id}`}>
          <h2 id={`home-${section.id}`}>{section.title}</h2>
          {HINT[section.id] && <p className="notice">{HINT[section.id]}</p>}
          <TrackList rows={section.tracks.map((track) => ({ key: track.id, track }))} onError={setError} />
        </section>
      ))}
    </>
  );
}
