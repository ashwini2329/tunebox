'use client';

import { AppShell } from '../../components/app-shell';
import { Cover } from '../../components/cover';
import { CloseIcon, DownIcon, PlayIcon, RadioIcon, ShuffleIcon, UpIcon } from '../../components/icons';
import { usePlayer } from '../../components/player';

function Queue() {
  const player = usePlayer();
  const { tracks, index } = player.queue;

  return (
    <>
      <div className="title-row">
        <h2>Queue</h2>
        <div className="actions">
          {tracks.length > index + 2 && (
            <button className="quiet" onClick={player.shuffle}>
              <ShuffleIcon size={18} /> Shuffle what is next
            </button>
          )}
        </div>
      </div>
      {player.radio && (
        <p className="notice radio-note">
          <RadioIcon size={18} /> Radio is on and keeps adding tracks.
          <button className="quiet" onClick={player.stopRadio}>
            Stop radio
          </button>
        </p>
      )}
      {tracks.length === 0 && (
        <div className="empty">
          <Cover seed="queue" />
          <h3>Nothing queued</h3>
          <p>Play something, or open the menu on a track and pick “Add to queue”.</p>
        </div>
      )}
      <ul>
        {tracks.map((track, i) => (
          <li key={track.id} aria-current={i === index} className={`track-item ${i < index ? 'played' : ''}`}>
            <div className="row">
              <button className="track" onClick={() => player.jumpTo(i)}>
                <span className="thumb">
                  <Cover seed={track.id} />
                  <span className="over" aria-hidden>
                    {i === index ? (
                      <span className={`eq ${player.playing ? '' : 'paused'}`}>
                        <i />
                        <i />
                        <i />
                      </span>
                    ) : (
                      <PlayIcon size={22} />
                    )}
                  </span>
                </span>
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
                    <UpIcon size={20} />
                  </button>
                  <button
                    className="icon"
                    aria-label={`Move ${track.title} down`}
                    disabled={i === tracks.length - 1}
                    onClick={() => player.moveInQueue(i, i + 1)}
                  >
                    <DownIcon size={20} />
                  </button>
                </>
              )}
              {i !== index && (
                <button
                  className="icon"
                  aria-label={`Remove ${track.title} from queue`}
                  onClick={() => player.removeFromQueue(track.id)}
                >
                  <CloseIcon size={20} />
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
