'use client';

import Hls from 'hls.js';
import Link from 'next/link';
import { createContext, CSSProperties, ReactNode, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { formatTime, getRadio, loadQueue, RequestError, saveQueue, startPlayback, Track } from '../lib/api';
import { discardPending, flush, report } from '../lib/events';
import { hueOf } from '../lib/cover';
import { Cover } from './cover';
import { NextIcon, PauseIcon, PlayIcon, PrevIcon, QueueIcon, RadioIcon, RepeatIcon, ShuffleIcon } from './icons';
import * as q from '../lib/queue';

type Repeat = 'off' | 'all' | 'one';

type Player = {
  current: Track | null;
  playing: boolean;
  queue: q.Queue;
  /** Whether the queue is being topped up from a radio. */
  radio: boolean;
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
  startRadio: (track: Track) => void;
  stopRadio: () => void;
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
  const heardRef = useRef<{ trackId: string | null; seconds: number; at: number; recorded: boolean }>({
    trackId: null,
    seconds: 0,
    at: 0,
    recorded: false,
  });
  // The track a radio was started from, which keeps its picks coherent
  const radioSeedRef = useRef<string | null>(null);
  const refillingRef = useRef(false);
  const restoredRef = useRef(false);
  const [queue, setQueue] = useState(q.emptyQueue);
  const [playing, setPlaying] = useState(false);
  const [time, setTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [error, setError] = useState('');
  const [missingId, setMissingId] = useState<string | null>(null);
  const [repeat, setRepeat] = useState<Repeat>('off');
  const [radio, setRadio] = useState(false);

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

  /** Called when the listener moves on: a track left before it counted is reported as a skip. */
  const finishListen = useCallback(() => {
    const heard = heardRef.current;
    if (heard.trackId && !heard.recorded && heard.seconds >= 1) {
      report({ type: 'skip', trackId: heard.trackId, msPlayed: Math.round(heard.seconds * 1000) });
    }
    heardRef.current = { trackId: null, seconds: 0, at: 0, recorded: false };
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
      if (mayRenew) {
        finishListen();
        heardRef.current = { trackId: track.id, seconds: 0, at: startAt, recorded: false };
      }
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
    [detach, start, finishListen],
  );

  const halt = useCallback(() => {
    finishListen();
    requestRef.current++;
    audioRef.current?.pause();
    detach();
    setPlaying(false);
    setTime(0);
    setError('');
  }, [detach, finishListen]);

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
      report({ type: 'play', trackId: current.id, msPlayed: Math.round(heard.seconds * 1000) });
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
    discardPending();
    radioSeedRef.current = null;
    setRadio(false);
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

  // The whole page takes its colours from the track that is playing
  useEffect(() => {
    document.documentElement.style.setProperty('--hue', String(current ? hueOf(current.id) : 265));
  }, [current]);

  // Events that could not be sent earlier get another try now and then
  useEffect(() => {
    const retry = () => void flush();
    const timer = setInterval(retry, 30_000);
    window.addEventListener('online', retry);
    window.addEventListener('pagehide', retry);
    return () => {
      clearInterval(timer);
      window.removeEventListener('online', retry);
      window.removeEventListener('pagehide', retry);
    };
  }, []);

  // A radio keeps a few tracks ahead of the listener
  const upcoming = queue.tracks.length - queue.index - 1;
  useEffect(() => {
    const seed = radioSeedRef.current;
    if (!radio || !seed || upcoming >= 3 || refillingRef.current) return;
    refillingRef.current = true;
    getRadio(seed, queue.tracks.map((t) => t.id))
      .then((more) => setQueue((now) => more.reduce((next, track) => q.insert(next, track, 'end'), now)))
      .catch(() => undefined)
      .finally(() => (refillingRef.current = false));
  }, [radio, upcoming, queue]);

  const value: Player = {
    current,
    playing,
    queue,
    missingId,
    radio,
    play: (track, list) => {
      if (track.id === current?.id && loadedRef.current === track.id) {
        toggle();
        return;
      }
      // Picking from a list leaves any radio
      radioSeedRef.current = null;
      setRadio(false);
      jump(q.fromList(list, track));
    },
    startRadio: (track) => {
      radioSeedRef.current = track.id;
      setRadio(true);
      jump({ tracks: [track], index: 0 });
    },
    stopRadio: () => {
      radioSeedRef.current = null;
      setRadio(false);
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
        <div className="player" role="region" aria-label="Player">
          <div className="now-left">
            <span className={`vinyl ${playing ? 'spinning' : ''}`}>
              <Cover seed={current.id} />
            </span>
            <div className="now">
              <strong>{current.title}</strong>
              <span>{error || (radio ? `${current.artist} · Radio` : current.artist)}</span>
            </div>
          </div>
          <div className="controls-col">
            <div className="controls">
              <button className="icon" onClick={() => setQueue((now) => q.shuffleUpcoming(now))} aria-label="Shuffle what is next">
                <ShuffleIcon size={20} />
              </button>
              <button className="icon" onClick={() => step(-1)} aria-label="Previous track">
                <PrevIcon size={24} />
              </button>
              <button className="main" onClick={toggle} aria-label={playing ? 'Pause' : 'Play'}>
                {playing ? <PauseIcon size={26} /> : <PlayIcon size={26} />}
              </button>
              <button className="icon" onClick={() => step(1)} aria-label="Next track">
                <NextIcon size={24} />
              </button>
              <button
                className="icon"
                style={{ position: 'relative' }}
                aria-pressed={repeat !== 'off'}
                aria-label={repeat === 'off' ? 'Repeat off' : repeat === 'all' ? 'Repeat all' : 'Repeat one'}
                onClick={() => setRepeat(repeat === 'off' ? 'all' : repeat === 'all' ? 'one' : 'off')}
              >
                <RepeatIcon size={20} />
                {repeat === 'one' && <span className="badge">1</span>}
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
                style={{ '--pct': `${duration ? (Math.min(time, duration) / duration) * 100 : 0}%` } as CSSProperties}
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
          <div className="right-col">
            {radio && (
              <button className="icon" aria-pressed="true" aria-label="Stop radio" title="Radio is on. Click to stop" onClick={() => { radioSeedRef.current = null; setRadio(false); }}>
                <RadioIcon size={22} />
              </button>
            )}
            <Link className="icon button-link" href="/queue" aria-label="Open the queue" title="Queue">
              <QueueIcon size={22} />
            </Link>
          </div>
        </div>
      )}
    </PlayerContext.Provider>
  );
}
