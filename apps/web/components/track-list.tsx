'use client';

import { ReactNode, useState } from 'react';
import {
  createPlaylist,
  editPlaylist,
  formatTime,
  listPlaylists,
  PlaylistSummary,
  setLiked,
  Track,
} from '../lib/api';
import { NameForm } from './name-form';
import { usePlayer } from './player';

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
  const [notice, setNotice] = useState('');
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
      setNotice(done ?? '');
    } catch (e) {
      onError((e as Error).message);
    }
  };

  async function toggleLike(track: Track) {
    const next = !(likes[track.id] ?? track.liked);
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
      <p role="status" className="notice">
        {notice}
      </p>
      <ul>
        {rows.map(({ key, track }, index) => {
          const ready = track.status === 'PUBLISHED';
          const liked = likes[track.id] ?? track.liked;
          const isCurrent = player.current?.id === track.id;
          return (
            <li key={key} aria-current={isCurrent}>
              <div className="row">
                <button className="track" disabled={!ready} onClick={() => player.play(track, playable)}>
                  <span aria-hidden>{isCurrent && player.playing ? '⏸' : '▶'}</span>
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
                  <span>{ready ? formatTime(track.durationMs / 1000) : ''}</span>
                </button>
                {ready && (
                  <button
                    className="icon"
                    aria-label={liked ? `Unlike ${track.title}` : `Like ${track.title}`}
                    aria-pressed={liked}
                    onClick={() => toggleLike(track)}
                  >
                    {liked ? '♥' : '♡'}
                  </button>
                )}
                <button
                  className="icon"
                  aria-label={`More for ${track.title}`}
                  aria-expanded={open === key}
                  onClick={() => (open === key ? close() : (setOpen(key), setPlaylists(null)))}
                >
                  ⋯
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
