'use client';

import { useEffect, useState } from 'react';
import { getHome, HomeSection, Track } from '../lib/api';
import { Cover } from './cover';
import { PlayIcon, RadioIcon } from './icons';
import { usePlayer } from './player';
import { TrackCard } from './track-card';

const HINT: Record<string, string> = {
  'for-you': 'Based on what you play, like and skip',
  trending: 'Most played by everyone this week',
  hindi: 'Independent Hindi artists',
};

function greeting() {
  const hour = new Date().getHours();
  return hour < 5 ? 'Still up?' : hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening';
}

/** The signed-in start page. It is rebuilt on every visit, so it follows what you have been listening to. */
export function Home() {
  const player = usePlayer();
  const [sections, setSections] = useState<HomeSection[] | null>(null);
  const [error, setError] = useState('');
  const [hello, setHello] = useState('Welcome back');

  useEffect(() => setHello(greeting()), []);
  useEffect(() => {
    getHome()
      .then(setSections)
      .catch((e: Error) => setError(e.message));
  }, [player.missingId]);

  const all = sections?.flatMap((s) => s.tracks) ?? [];
  const picks = sections?.find((s) => s.id === 'for-you')?.tracks ?? sections?.find((s) => s.id === 'trending')?.tracks ?? all;
  const unique = (list: Track[]) => [...new Map(list.map((t) => [t.id, t])).values()];
  const first = picks[0];

  return (
    <>
      <section className="hero">
        <div className="chips">
          <span className="chip">{hello}</span>
          {all.length > 0 && <span className="chip">{unique(all).length} tracks for you</span>}
        </div>
        <h2>Turn it up. What’s the mood?</h2>
        <p>Jump in with a mix picked from what you play, like and skip, or start a radio that never ends.</p>
        <div className="actions">
          <button className="button" disabled={!first} onClick={() => first && player.play(first, unique(picks))}>
            <PlayIcon size={18} /> Play something
          </button>
          <button className="quiet" disabled={!first} onClick={() => first && player.startRadio(first)}>
            <RadioIcon size={18} /> Start a radio
          </button>
        </div>
        {all.length > 0 && (
          <div className="discs" aria-hidden>
            {unique(all)
              .slice(0, 3)
              .map((t) => (
                <Cover key={t.id} seed={t.id} />
              ))}
          </div>
        )}
      </section>

      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      {!sections && !error && (
        <>
          <div className="skeleton" />
          <div className="skeleton" />
        </>
      )}
      {sections?.length === 0 && (
        <div className="empty">
          <Cover seed="empty" />
          <h3>It’s quiet in here</h3>
          <p>Upload a track to get the party started.</p>
        </div>
      )}
      {sections?.map((section) => (
        <section key={section.id} aria-labelledby={`home-${section.id}`}>
          <div className="shelf-head">
            <h2 id={`home-${section.id}`}>{section.title}</h2>
            {HINT[section.id] && <p className="notice">{HINT[section.id]}</p>}
          </div>
          {section.id === 'jump-back' ? (
            <ul className="tile-row shelf-list">
              {section.tracks.map((track) => (
                <li key={track.id}>
                  <button className="tile" onClick={() => player.play(track, section.tracks)}>
                    <Cover seed={track.id} />
                    <span className="meta">
                      <strong>{track.title}</strong>
                      <span>{track.artist}</span>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <ul className="shelf">
              {section.tracks.map((track, i) => (
                <li key={track.id}>
                  <TrackCard track={track} list={section.tracks} rank={section.id === 'trending' ? i + 1 : undefined} />
                </li>
              ))}
            </ul>
          )}
        </section>
      ))}
    </>
  );
}
