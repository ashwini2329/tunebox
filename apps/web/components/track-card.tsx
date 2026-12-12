'use client';

import { CSSProperties, MouseEvent } from 'react';
import { Track } from '../lib/api';
import { hueOf } from '../lib/cover';
import { Cover } from './cover';
import { PauseIcon, PlayIcon } from './icons';
import { usePlayer } from './player';

/** An album-style card. The art leans towards the pointer, and a play button rises on hover. */
export function TrackCard({ track, list, rank }: { track: Track; list: Track[]; rank?: number }) {
  const player = usePlayer();
  const isCurrent = player.current?.id === track.id;

  function lean(event: MouseEvent<HTMLButtonElement>) {
    const box = event.currentTarget.getBoundingClientRect();
    const x = (event.clientX - box.left) / box.width - 0.5;
    const y = (event.clientY - box.top) / box.height - 0.5;
    event.currentTarget.style.setProperty('--ry', `${(x * 12).toFixed(1)}deg`);
    event.currentTarget.style.setProperty('--rx', `${(-y * 12).toFixed(1)}deg`);
  }
  function level(event: MouseEvent<HTMLButtonElement>) {
    event.currentTarget.style.setProperty('--ry', '0deg');
    event.currentTarget.style.setProperty('--rx', '0deg');
  }

  return (
    <button
      className="card-track"
      aria-current={isCurrent}
      aria-label={`${isCurrent && player.playing ? 'Pause' : 'Play'} ${track.title} by ${track.artist}`}
      style={{ '--card-hue': hueOf(track.id) } as CSSProperties}
      onMouseMove={lean}
      onMouseLeave={level}
      onClick={() => player.play(track, list)}
    >
      <span className="art">
        <Cover seed={track.id} />
        {rank !== undefined && <span className="rank">{rank}</span>}
        <span className="go" aria-hidden>
          {isCurrent && player.playing ? <PauseIcon size={22} /> : <PlayIcon size={22} />}
        </span>
      </span>
      <span className="meta">
        <strong>{track.title}</strong>
        <span>{track.plays ? `${track.artist} · ${track.plays} ${track.plays === 1 ? 'play' : 'plays'}` : track.artist}</span>
      </span>
    </button>
  );
}
