'use client';

import { useParams, useRouter } from 'next/navigation';
import { useCallback, useEffect, useState } from 'react';
import { AppShell } from '../../../components/app-shell';
import { Cover } from '../../../components/cover';
import { PlayIcon } from '../../../components/icons';
import { NameForm } from '../../../components/name-form';
import { usePlayer } from '../../../components/player';
import { TrackList } from '../../../components/track-list';
import {
  deletePlaylist,
  editPlaylist,
  getPlaylist,
  Playlist,
  PlaylistEdit,
  renamePlaylist,
  RequestError,
} from '../../../lib/api';

function PlaylistView({ id }: { id: string }) {
  const router = useRouter();
  const player = usePlayer();
  const { missingId } = player;
  const [playlist, setPlaylist] = useState<Playlist | null>(null);
  const [error, setError] = useState('');
  const [confirming, setConfirming] = useState(false);
  const [renaming, setRenaming] = useState(false);

  const reload = useCallback(
    () =>
      getPlaylist(id)
        .then(setPlaylist)
        .catch((e: Error) => setError(e.message)),
    [id],
  );

  useEffect(() => {
    void reload();
  }, [reload, missingId]);

  async function change(edit: PlaylistEdit) {
    try {
      setPlaylist(await editPlaylist(id, playlist!.version, edit));
      setError('');
    } catch (e) {
      setError((e as Error).message);
      // Someone else changed it: show their version, so the next edit applies to it
      if (e instanceof RequestError && (e.status === 409 || e.status === 404)) await reload();
    }
  }

  async function rename(title: string) {
    setRenaming(false);
    try {
      await renamePlaylist(id, title);
      await reload();
    } catch (e) {
      setError((e as Error).message);
    }
  }

  async function destroy() {
    if (!confirming) return setConfirming(true);
    try {
      await deletePlaylist(id);
      router.push('/playlists');
    } catch (e) {
      setError((e as Error).message);
    }
  }

  const items = playlist?.items ?? [];

  return (
    <>
      <div className="playlist-hero">
        <Cover seed={id} />
        <div className="hero-text">
          <p className="notice">Playlist · {items.length} {items.length === 1 ? 'track' : 'tracks'}</p>
          <h2 className="big gradient-text">{playlist?.title ?? 'Playlist'}</h2>
        {playlist && (
          <div className="actions">
            <button disabled={!items.length} onClick={() => player.play(items[0].track, items.map((i) => i.track))}>
              <PlayIcon size={18} /> Play
            </button>
            <button className="quiet" aria-expanded={renaming} onClick={() => setRenaming(!renaming)}>
              Rename
            </button>
            <button className="quiet" onClick={destroy}>
              {confirming ? 'Confirm delete' : 'Delete playlist'}
            </button>
          </div>
        )}
        </div>
      </div>
      {renaming && playlist && (
        <NameForm label="Playlist name" button="Save" initial={playlist.title} onSubmit={rename} />
      )}
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      {!playlist && !error && <div className="skeleton" />}
      {playlist && items.length === 0 && (
        <div className="empty">
          <Cover seed={id} />
          <h3>Empty so far</h3>
          <p>Open the menu on any track to add it here.</p>
        </div>
      )}
      <TrackList
        rows={items.map((item) => ({ key: item.id, track: item.track }))}
        onError={setError}
        actions={(index, close) => {
          const act = (edit: PlaylistEdit) => () => {
            close();
            void change(edit);
          };
          const itemId = items[index].id;
          return (
            <>
              {index > 0 && (
                <button className="quiet" onClick={act({ op: 'move', itemId, toIndex: index - 1 })}>
                  Move up
                </button>
              )}
              {index < items.length - 1 && (
                <button className="quiet" onClick={act({ op: 'move', itemId, toIndex: index + 1 })}>
                  Move down
                </button>
              )}
              <button className="quiet" onClick={act({ op: 'remove', itemId })}>
                Remove from playlist
              </button>
            </>
          );
        }}
      />
    </>
  );
}

export default function PlaylistPage() {
  const { id } = useParams<{ id: string }>();
  return (
    <AppShell>
      <PlaylistView id={id} />
    </AppShell>
  );
}
