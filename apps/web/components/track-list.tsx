'use client';

import { CSSProperties, ReactNode, useState } from 'react';
import {
  createPlaylist,
  editPlaylist,
  formatTime,
  listPlaylists,
  PlaylistSummary,
  setLiked,
  Track,
} from '../lib/api';
import { Cover } from './cover';
import { HeartFilledIcon, HeartIcon, MoreIcon, PlayIcon } from './icons';
import { NameForm } from './name-form';
import { usePlayer } from './player';
import { useToast } from './toast';

type Props = {
  rows: { key: string; track: Track }[];
  /** Extra menu entries for one row, such as "Remove from playlist". */
  actions?: (index: number, close: () => void) => ReactNode;
  onLiked?: (track: Track, liked: boolean) => void;
  onError: (message: string) => void;
};

/** Rows of tracks with play, like and a menu. Used by every page that lists music. */
export function TrackList({ rows, actions, onLiked, onError }: Props) {
  const player = usePlayer();
  const [open, setOpen] = useState<string | null>(null);
  const [playlists, setPlaylists] = useState<PlaylistSummary[] | null>(null);
  const toast = useToast();
  const [popped, setPopped] = useState<string | null>(null);
  // Likes changed here, so the heart updates without reloading the list
  const [likes, setLikes] = useState<Record<string, boolean>>({});
  const playable = rows.map((r) => r.track).filter((t) => t.status === 'PUBLISHED');

  const close = () => {
    setOpen(null);
    setPlaylists(null);
  };

  const run = async (work: () => Promise<unknown>, done?: string) => {
    close();
    try {
      await work();
      onError('');
      if (done) toast(done);
    } catch (e) {
      onError((e as Error).message);
    }
  };

  async function toggleLike(track: Track) {
    const next = !(likes[track.id] ?? track.liked);
    setPopped(next ? track.id : null);
    if (next) toast(`Liked “${track.title}”`);
    setLikes((now) => ({ ...now, [track.id]: next }));
    try {
      await setLiked(track.id, next);
      onLiked?.(track, next);
    } catch (e) {
      setLikes((now) => ({ ...now, [track.id]: !next }));
      onError((e as Error).message);
    }
  }

  async function choosePlaylist() {
    try {
      setPlaylists(await listPlaylists());
    } catch (e) {
      onError((e as Error).message);
    }
  }

  function addToNew(track: Track, title: string) {
    void run(async () => {
      const created = await createPlaylist(title);
      await editPlaylist(created.id, created.version, { op: 'add', trackId: track.id });
    }, `Added to ${title}`);
  }

  return (
    <>
      <ul>
        {rows.map(({ key, track }, index) => {
          const ready = track.status === 'PUBLISHED';
          const liked = likes[track.id] ?? track.liked;
          const isCurrent = player.current?.id === track.id;
          return (
            <li key={key} className="track-item" aria-current={isCurrent} style={{ '--i': Math.min(index, 14) } as CSSProperties}>
              <div className="row">
                <button className="track" disabled={!ready} onClick={() => player.play(track, playable)}>
                  <span className="thumb">
                    <Cover seed={track.id} />
                    <span className="over" aria-hidden>
                      {isCurrent ? (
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
                    <span>
                      {track.status === 'PROCESSING'
                        ? 'Processing…'
                        : track.status === 'FAILED'
                          ? `Failed: ${track.failureReason}`
                          : track.plays
                            ? `${track.artist} · ${track.plays} ${track.plays === 1 ? 'play' : 'plays'}`
                            : track.artist}
                    </span>
                  </span>
                  <span className="dur">{ready ? formatTime(track.durationMs / 1000) : ''}</span>
                </button>
                {ready && (
                  <button
                    className={`icon heart ${popped === track.id && liked ? 'pop' : ''}`}
                    aria-label={liked ? `Unlike ${track.title}` : `Like ${track.title}`}
                    aria-pressed={liked}
                    onClick={() => toggleLike(track)}
                  >
                    {liked ? <HeartFilledIcon size={22} /> : <HeartIcon size={22} />}
                  </button>
                )}
                <button
                  className="icon"
                  aria-label={`More for ${track.title}`}
                  aria-expanded={open === key}
                  onClick={() => (open === key ? close() : (setOpen(key), setPlaylists(null)))}
                >
                  <MoreIcon size={22} />
                </button>
              </div>
              {open === key && (
                <div className="menu">
                  {playlists ? (
                    <>
                      {playlists.map((p) => (
                        <button
                          key={p.id}
                          className="quiet"
                          onClick={() =>
                            run(
                              () => editPlaylist(p.id, p.version, { op: 'add', trackId: track.id }),
                              `Added to ${p.title}`,
                            )
                          }
                        >
                          {p.title}
                        </button>
                      ))}
                      <NameForm label="New playlist name" button="Create and add" onSubmit={(name) => addToNew(track, name)} />
                    </>
                  ) : (
                    <>
                      {ready && (
                        <>
                          <button
                            className="quiet"
                            onClick={() => run(async () => player.playNext(track), 'Playing next')}
                          >
                            Play next
                          </button>
                          <button
                            className="quiet"
                            onClick={() => run(async () => player.addToQueue(track), 'Added to queue')}
                          >
                            Add to queue
                          </button>
                          <button className="quiet" onClick={() => run(async () => player.startRadio(track), 'Radio started')}>
                            Start radio
                          </button>
                          <button className="quiet" onClick={choosePlaylist}>
                            Add to playlist…
                          </button>
                        </>
                      )}
                      {actions?.(index, close)}
                    </>
                  )}
                </div>
              )}
            </li>
          );
        })}
      </ul>
    </>
  );
}
