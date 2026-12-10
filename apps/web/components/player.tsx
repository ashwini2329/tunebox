'use client';

import Hls from 'hls.js';
import { createContext, ReactNode, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { formatTime, RequestError, startPlayback, Track } from '../lib/api';

type Player = {
  current: Track | null;
  playing: boolean;
  /** The last track that turned out to have been deleted, so lists can refresh. */
  missingId: string | null;
  play: (track: Track, queue: Track[]) => void;
  stop: () => void;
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
  const queueRef = useRef<Track[]>([]);
  // Counts load requests so that a slow, superseded one is ignored
  const requestRef = useRef(0);
  const [current, setCurrent] = useState<Track | null>(null);
  const [playing, setPlaying] = useState(false);
  const [time, setTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [error, setError] = useState('');
  const [missingId, setMissingId] = useState<string | null>(null);

  const detach = useCallback(() => {
    hlsRef.current?.destroy();
    hlsRef.current = null;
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
      setCurrent(track);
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
              setError('Playback failed. Press the track again.');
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
        if (e instanceof RequestError && e.status === 404) setMissingId(track.id);
        setError(e instanceof Error ? e.message : 'Playback failed');
        setPlaying(false);
      }
    },
    [detach, start],
  );

  const play = useCallback(
    (track: Track, queue: Track[]) => {
      queueRef.current = queue;
      if (track.id === current?.id && !error) {
        if (audioRef.current?.paused) start();
        else audioRef.current?.pause();
        return;
      }
      void load(track);
    },
    [current, error, load, start],
  );

  const stop = useCallback(() => {
    requestRef.current++;
    audioRef.current?.pause();
    detach();
    setCurrent(null);
    setPlaying(false);
  }, [detach]);

  useEffect(() => detach, [detach]);

  const step = (offset: number) => {
    const queue = queueRef.current;
    const next = queue[queue.findIndex((t) => t.id === current?.id) + offset];
    if (next) void load(next);
  };

  return (
    <PlayerContext.Provider value={{ current, playing, missingId, play, stop }}>
      {children}
      <audio
        ref={audioRef}
        onPlay={() => setPlaying(true)}
        onPause={() => setPlaying(false)}
        onTimeUpdate={(e) => setTime(e.currentTarget.currentTime)}
        onDurationChange={(e) => Number.isFinite(e.currentTarget.duration) && setDuration(e.currentTarget.duration)}
        onEnded={() => step(1)}
      />
      {current && (
        <div className="player">
          <div className="now">
            <strong>{current.title}</strong>
            <span>{error || current.artist}</span>
          </div>
          <div className="controls">
            <button className="quiet" onClick={() => step(-1)} aria-label="Previous track">
              ⏮
            </button>
            <button onClick={() => play(current, queueRef.current)} aria-label={playing ? 'Pause' : 'Play'}>
              {playing ? '⏸' : '▶'}
            </button>
            <button className="quiet" onClick={() => step(1)} aria-label="Next track">
              ⏭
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
