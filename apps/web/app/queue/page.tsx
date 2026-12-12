'use client';

import { AppShell } from '../../components/app-shell';
import { usePlayer } from '../../components/player';

function Queue() {
  const player = usePlayer();
  const { tracks, index } = player.queue;

  return (
    <>
      <h2>Queue</h2>
      {player.radio && (
        <p className="notice" style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
          Radio is on and keeps adding tracks.
          <button className="quiet" onClick={player.stopRadio}>
            Stop radio
          </button>
        </p>
      )}
      {tracks.length === 0 && <p>The queue is empty. Play something, or use ⋯ on a track.</p>}
      {tracks.length > index + 2 && (
        <button className="quiet" onClick={player.shuffle}>
          Shuffle what is next
        </button>
      )}
      <ul>
        {tracks.map((track, i) => (
          <li key={track.id} aria-current={i === index} className={i < index ? 'played' : undefined}>
            <div className="row">
              <button className="track" onClick={() => player.jumpTo(i)}>
                <span aria-hidden>{i === index ? (player.playing ? '⏸' : '▶') : i + 1}</span>
                <span className="meta">
                  <strong>{track.title}</strong>
                  <span>{track.artist}</span>
                </span>
              </button>
              {i > index && (
                <>
                  <button
                    className="icon"
                    aria-label={`Move ${track.title} up`}
                    disabled={i === index + 1}
                    onClick={() => player.moveInQueue(i, i - 1)}
                  >
                    ↑
                  </button>
                  <button
                    className="icon"
                    aria-label={`Move ${track.title} down`}
                    disabled={i === tracks.length - 1}
                    onClick={() => player.moveInQueue(i, i + 1)}
                  >
                    ↓
                  </button>
                </>
              )}
              {i !== index && (
                <button
                  className="icon"
                  aria-label={`Remove ${track.title} from queue`}
                  onClick={() => player.removeFromQueue(track.id)}
                >
                  ✕
                </button>
              )}
            </div>
          </li>
        ))}
      </ul>
    </>
  );
}

export default function QueuePage() {
  return (
    <AppShell>
      <Queue />
    </AppShell>
  );
}
