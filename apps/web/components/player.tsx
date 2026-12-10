'use client';

import Hls from 'hls.js';
import { createContext, ReactNode, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { formatTime, loadQueue, recordPlay, RequestError, saveQueue, startPlayback, Track } from '../lib/api';
import * as q from '../lib/queue';

type Repeat = 'off' | 'all' | 'one';

type Player = {
  current: Track | null;
  playing: boolean;
  queue: q.Queue;
  /** The last track that turned out to have been deleted, so lists can refresh. */
  missingId: string | null;
  /** Play a track; the list it was picked from becomes the queue. */
  play: (track: Track, list: Track[]) => void;
  jumpTo: (index: number) => void;
  playNext: (track: Track) => void;
  addToQueue: (track: Track) => void;
  removeFromQueue: (trackId: string) => void;
  moveInQueue: (from: number, to: number) => void;
  shuffle: () => void;
  /** Take a deleted track out of the queue, stopping it if it is playing. */
  forget: (trackId: string) => void;
  /** Bring back the queue saved by an earlier session. */
  restore: () => void;
  /** Clear everything, for sign-out. */
  reset: () => void;
};

const PlayerContext = createContext<Player | null>(null);

export function usePlayer() {
  const player = useContext(PlayerContext);
  if (!player) throw new Error('usePlayer needs a PlayerProvider');
  return player;
}

/** Lives in the root layout, so music keeps playing while pages change. */
export function PlayerProvider({ children }: { children: ReactNode }) {
  const audioRef = useRef<HTMLAudioElement>(null);
  const hlsRef = useRef<Hls | null>(null);
  // The track the audio element holds, which a restored queue does not have yet
  const loadedRef = useRef<string | null>(null);
  // Counts load requests so that a slow, superseded one is ignored
  const requestRef = useRef(0);
  // Seconds actually heard of the current track, for the listening history
  const heardRef = useRef({ seconds: 0, at: 0, recorded: false });
  const restoredRef = useRef(false);
  const [queue, setQueue] = useState(q.emptyQueue);
  const [playing, setPlaying] = useState(false);
  const [time, setTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [error, setError] = useState('');
  const [missingId, setMissingId] = useState<string | null>(null);
  const [repeat, setRepeat] = useState<Repeat>('off');

  const current = queue.tracks[queue.index] ?? null;

  const detach = useCallback(() => {
    hlsRef.current?.destroy();
    hlsRef.current = null;
    loadedRef.current = null;
    audioRef.current?.removeAttribute('src');
  }, []);

  const start = useCallback(() => {
    // Rejected when the browser wants another click first; the play button covers that
    audioRef.current?.play().catch(() => setPlaying(false));
  }, []);

  const load = useCallback(
    async (track: Track, startAt = 0, mayRenew = true) => {
      const request = ++requestRef.current;
      const audio = audioRef.current!;
      detach();
      // Safari only allows later play() calls if the element is touched during the click
      audio.load();
      loadedRef.current = track.id;
      // A renewed link continues the same listen
      if (mayRenew) heardRef.current = { seconds: 0, at: startAt, recorded: false };
      setTime(startAt);
      setDuration(track.durationMs / 1000);
      setError('');
      try {
        const { manifestUrl } = await startPlayback(track.id);
        if (request !== requestRef.current) return;

        if (Hls.isSupported()) {
          // Fetch about 30 seconds ahead, not the whole track
          const hls = new Hls({ startPosition: startAt, maxBufferLength: 30, maxMaxBufferLength: 30 });
          hlsRef.current = hls;
          hls.on(Hls.Events.MANIFEST_PARSED, start);
          hls.on(Hls.Events.ERROR, (_event, data) => {
            if (!data.fatal) return;
            // The signed link may have expired during a long pause: get a new one, once
            if (data.type === Hls.ErrorTypes.NETWORK_ERROR && mayRenew) {
              void load(track, audio.currentTime || startAt, false);
            } else {
              loadedRef.current = null;
              setError('Playback failed. Press play to try again.');
              setPlaying(false);
            }
          });
          hls.loadSource(manifestUrl);
          hls.attachMedia(audio);
        } else {
          audio.src = manifestUrl;
          audio.currentTime = startAt;
          start();
        }
      } catch (e) {
        if (request !== requestRef.current) return;
        loadedRef.current = null;
        if (e instanceof RequestError && e.status === 404) setMissingId(track.id);
        setError(e instanceof Error ? e.message : 'Playback failed');
        setPlaying(false);
      }
    },
    [detach, start],
  );

  const halt = useCallback(() => {
    requestRef.current++;
    audioRef.current?.pause();
    detach();
    setPlaying(false);
    setTime(0);
    setError('');
  }, [detach]);

  const toggle = () => {
    if (!current) return;
    if (loadedRef.current !== current.id) void load(current);
    else if (audioRef.current?.paused) start();
    else audioRef.current?.pause();
  };

  const jump = (next: q.Queue) => {
    setQueue(next);
    const track = next.tracks[next.index];
    if (track) void load(track);
  };

  const step = (offset: number) => {
    const { tracks, index } = queue;
    let next = index + offset;
    if (repeat === 'all' && tracks.length) next = (next + tracks.length) % tracks.length;
    if (tracks[next]) jump({ tracks, index: next });
  };

  const ended = () => {
    if (repeat === 'one' && current) void load(current);
    else step(1);
  };

  const forget = (trackId: string) => {
    if (current?.id === trackId) halt();
    setQueue((now) => q.remove(now, trackId));
  };

  const progressed = (seconds: number) => {
    setTime(seconds);
    const heard = heardRef.current;
    const step = seconds - heard.at;
    heard.at = seconds;
    // Seeking jumps; only small steps forward are listening
    if (step > 0 && step < 2) heard.seconds += step;
    if (!heard.recorded && current && duration && heard.seconds >= Math.min(30, duration / 2)) {
      heard.recorded = true;
      recordPlay(current.id).catch(() => undefined);
    }
  };

  const restore = useCallback(() => {
    if (restoredRef.current) return;
    restoredRef.current = true;
    loadQueue()
      .then((saved) => {
        // Do not overwrite something the user has started in the meantime
        setQueue((now) => (now.tracks.length ? now : { tracks: saved.tracks, index: saved.currentIndex }));
      })
      .catch(() => (restoredRef.current = false));
  }, []);

  const reset = useCallback(() => {
    halt();
    restoredRef.current = false;
    setQueue(q.emptyQueue);
  }, [halt]);

  // Keep the saved copy up to date, once the earlier one has been read
  const savedAs = queue.tracks.map((t) => t.id).join() + ':' + queue.index;
  useEffect(() => {
    if (!restoredRef.current) return;
    const timer = setTimeout(() => {
      const ids = savedAs.split(':')[0];
      saveQueue(ids ? ids.split(',') : [], Number(savedAs.split(':')[1])).catch(() => undefined);
    }, 500);
    return () => clearTimeout(timer);
  }, [savedAs]);

  useEffect(() => detach, [detach]);

  const value: Player = {
    current,
    playing,
    queue,
    missingId,
    play: (track, list) => {
      if (track.id === current?.id && loadedRef.current === track.id) toggle();
      else jump(q.fromList(list, track));
    },
    jumpTo: (index) => jump({ ...queue, index }),
    playNext: (track) => setQueue((now) => q.insert(now, track, 'next')),
    addToQueue: (track) => setQueue((now) => q.insert(now, track, 'end')),
    removeFromQueue: forget,
    moveInQueue: (from, to) => setQueue((now) => q.move(now, from, to)),
    shuffle: () => setQueue((now) => q.shuffleUpcoming(now)),
    forget,
    restore,
    reset,
  };

  return (
    <PlayerContext.Provider value={value}>
      {children}
      <audio
        ref={audioRef}
        onPlay={() => setPlaying(true)}
        onPause={() => setPlaying(false)}
        onTimeUpdate={(e) => progressed(e.currentTarget.currentTime)}
        onDurationChange={(e) => Number.isFinite(e.currentTarget.duration) && setDuration(e.currentTarget.duration)}
        onEnded={ended}
      />
      {current && (
        <div className="player">
          <div className="now">
            <strong>{current.title}</strong>
            <span>{error || current.artist}</span>
          </div>
          <div className="controls">
            <button className="quiet" onClick={() => setQueue((now) => q.shuffleUpcoming(now))}>
              Shuffle
            </button>
            <button className="quiet" onClick={() => step(-1)} aria-label="Previous track">
              ⏮
            </button>
            <button onClick={toggle} aria-label={playing ? 'Pause' : 'Play'}>
              {playing ? '⏸' : '▶'}
            </button>
            <button className="quiet" onClick={() => step(1)} aria-label="Next track">
              ⏭
            </button>
            <button
              className="quiet"
              aria-pressed={repeat !== 'off'}
              onClick={() => setRepeat(repeat === 'off' ? 'all' : repeat === 'all' ? 'one' : 'off')}
            >
              {repeat === 'off' ? 'Repeat' : repeat === 'all' ? 'Repeat all' : 'Repeat one'}
            </button>
          </div>
          <div className="seek">
            <span>{formatTime(time)}</span>
            <input
              type="range"
              aria-label="Seek"
              min={0}
              max={duration || 0}
              step={0.1}
              value={Math.min(time, duration)}
              onChange={(e) => {
                if (loadedRef.current !== current.id) return;
                const value = Number(e.target.value);
                audioRef.current!.currentTime = value;
                setTime(value);
              }}
            />
            <span>{formatTime(duration)}</span>
          </div>
        </div>
      )}
    </PlayerContext.Provider>
  );
}
