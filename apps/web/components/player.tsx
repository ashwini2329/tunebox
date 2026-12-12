'use client';

import Hls from 'hls.js';
import Link from 'next/link';
import { createContext, CSSProperties, ReactNode, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { currentUser, formatTime, getRadio, loadQueue, RequestError, saveQueue, startPlayback, Track } from '../lib/api';
import { Connection, DeviceInfo, RemoteState, ServerMessage, thisDevice } from '../lib/connect';
import { discardPending, flush, report } from '../lib/events';
import { hueOf } from '../lib/cover';
import { Cover } from './cover';
import { DevicePicker } from './device-picker';
import { NextIcon, PauseIcon, PlayIcon, PrevIcon, QueueIcon, RadioIcon, RepeatIcon, ShuffleIcon } from './icons';
import * as q from '../lib/queue';
import { useToast } from './toast';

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
  /** Your other devices that are online, and the one that is playing. */
  devices: DeviceInfo[];
  activeId: string | null;
  deviceId: string;
  /** Move playback to a device (possibly this one). */
  transfer: (deviceId: string) => void;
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
  const toast = useToast();

  // ---- Other devices ----
  const connRef = useRef<Connection | null>(null);
  const meRef = useRef<DeviceInfo>({ id: '', name: '' });
  const sentQueueRef = useRef('');
  const lastSeekRef = useRef(0);
  const handlerRef = useRef<(message: ServerMessage) => void>(() => undefined);
  const reportRef = useRef<() => void>(() => undefined);
  const [myId, setMyId] = useState('');
  const [devices, setDevices] = useState<DeviceInfo[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  // What the playing device last said, and when it arrived, so the progress bar can keep moving
  const [remote, setRemote] = useState<{ state: RemoteState & { queue: Track[] }; at: number } | null>(null);
  const [now, setNow] = useState(0);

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
    if (!connRef.current) {
      const me = thisDevice();
      meRef.current = me;
      setMyId(me.id);
      connRef.current = new Connection(
        me,
        (message) => handlerRef.current(message),
        () => {
          // A new connection knows nothing yet: tell it about this device again
          sentQueueRef.current = '';
          reportRef.current();
        },
        () => currentUser(),
      );
      connRef.current.start();
    }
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
    connRef.current?.stop();
    connRef.current = null;
    setDevices([]);
    setActiveId(null);
    setRemote(null);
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

  // ---- Control from other devices ----
  const runCommand = (cmd: string, positionMs?: number) => {
    const audio = audioRef.current;
    if (cmd === 'pause') audio?.pause();
    else if (cmd === 'play') {
      if (current && (loadedRef.current !== current.id || audio?.paused)) toggle();
    } else if (cmd === 'toggle') toggle();
    else if (cmd === 'next') step(1);
    else if (cmd === 'prev') step(-1);
    else if (cmd === 'seek' && positionMs !== undefined && audio && current && loadedRef.current === current.id) {
      audio.currentTime = positionMs / 1000;
      setTime(positionMs / 1000);
    }
  };

  /** Another device handed playback to this one. */
  const takeOver = (state: RemoteState & { queue: Track[] }) => {
    const index = Math.min(state.index, state.queue.length - 1);
    if (index < 0) return;
    radioSeedRef.current = null;
    setRadio(false);
    setRepeat(state.repeat);
    setQueue({ tracks: state.queue, index });
    void load(state.queue[index], state.positionMs / 1000);
  };

  const onServer = (message: ServerMessage) => {
    if (message.type === 'devices') {
      setDevices(message.devices);
      setActiveId(message.activeId);
    } else if (message.type === 'state') {
      if (message.from === meRef.current.id) return;
      const incoming = message.state;
      setRemote((before) =>
        incoming ? { state: { ...incoming, queue: incoming.queue ?? before?.state.queue ?? [] }, at: Date.now() } : null,
      );
    } else if (message.type === 'command') runCommand(message.cmd, message.positionMs);
    else if (message.type === 'take') {
      if (message.state) takeOver(message.state);
    } else if (message.type === 'error') toast(message.code === 'offline' ? 'That device is not online any more' : 'Something went wrong');
  };

  const reportState = () => {
    const conn = connRef.current;
    if (!conn || !current) return;
    // An idle device that is not the player has nothing to report
    if (!playing && activeId !== meRef.current.id) return;
    const audio = audioRef.current;
    const seconds = loadedRef.current === current.id && audio ? audio.currentTime : time;
    // Only a window of a very long queue is shared
    const start = Math.max(0, Math.min(queue.index - 20, queue.tracks.length - 200));
    const key = queue.tracks.map((t) => t.id).join();
    const withQueue = key !== sentQueueRef.current;
    const sent = conn.send({
      type: 'state',
      state: {
        trackId: current.id,
        positionMs: Math.round(seconds * 1000),
        playing,
        repeat,
        index: queue.index - start,
        ...(withQueue ? { queue: queue.tracks.slice(start, start + 200) } : {}),
      },
    });
    if (sent && withQueue) sentQueueRef.current = key;
  };

  useEffect(() => {
    handlerRef.current = onServer;
    reportRef.current = reportState;
  });

  // Tell the other devices when something changes, and now and then while playing
  const queueKey = queue.tracks.map((t) => t.id).join();
  useEffect(() => {
    reportRef.current();
  }, [current?.id, playing, repeat, queueKey, queue.index, activeId]);
  useEffect(() => {
    if (!playing) return;
    const timer = setInterval(() => reportRef.current(), 5000);
    return () => clearInterval(timer);
  }, [playing]);
  useEffect(() => {
    const audio = audioRef.current;
    const seeked = () => reportRef.current();
    audio?.addEventListener('seeked', seeked);
    return () => audio?.removeEventListener('seeked', seeked);
  }, []);
  useEffect(() => () => connRef.current?.stop(), []);

  // What the bar shows: this device, or the one that is playing elsewhere
  const remoteTrack = remote?.state.queue.find((t) => t.id === remote.state.trackId);
  const elsewhere = !!remoteTrack && activeId !== null && activeId !== myId;
  const snapshot = !!remoteTrack && activeId === null && !current;
  const remoteView = elsewhere || snapshot;
  const remotePlaying = remoteView && !!remote?.state.playing && elsewhere;
  useEffect(() => {
    if (!remotePlaying) return;
    const timer = setInterval(() => setNow(Date.now()), 500);
    return () => clearInterval(timer);
  }, [remotePlaying]);

  const shown = remoteView ? remoteTrack! : current;
  const shownPlaying = remoteView ? remotePlaying : playing;
  const remoteSeconds =
    remoteView && remote
      ? Math.min(remoteTrack!.durationMs / 1000, (remote.state.positionMs + (remotePlaying ? Math.max(0, Math.max(now, remote.at) - remote.at) : 0)) / 1000)
      : 0;
  const shownTime = remoteView ? remoteSeconds : time;
  const shownDuration = remoteView ? remoteTrack!.durationMs / 1000 : duration;
  const activeName = devices.find((d) => d.id === activeId)?.name ?? 'another device';

  const transfer = (deviceId: string) => connRef.current?.send({ type: 'transfer', to: deviceId });
  const remoteCommand = (cmd: 'toggle' | 'next' | 'prev' | 'seek', positionMs?: number) => {
    if (snapshot) return transfer(myId);
    if (activeId) connRef.current?.send({ type: 'command', to: activeId, cmd, positionMs });
  };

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
    devices,
    activeId,
    deviceId: myId,
    transfer,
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
      {shown && (
        <div className="player" role="region" aria-label="Player">
          <div className="now-left">
            <span className={`vinyl ${shownPlaying ? 'spinning' : ''}`}>
              <Cover seed={shown.id} />
            </span>
            <div className="now">
              <strong>{shown.title}</strong>
              <span>
                {remoteView
                  ? snapshot
                    ? 'Continue on this device'
                    : `Playing on ${activeName}`
                  : error || (radio ? `${shown.artist} · Radio` : shown.artist)}
              </span>
            </div>
          </div>
          <div className="controls-col">
            <div className="controls">
              <button
                className="icon"
                disabled={remoteView}
                onClick={() => setQueue((now) => q.shuffleUpcoming(now))}
                aria-label="Shuffle what is next"
              >
                <ShuffleIcon size={20} />
              </button>
              <button className="icon" onClick={() => (remoteView ? remoteCommand('prev') : step(-1))} aria-label="Previous track">
                <PrevIcon size={24} />
              </button>
              <button
                className="main"
                onClick={() => (remoteView ? remoteCommand('toggle') : toggle())}
                aria-label={shownPlaying ? 'Pause' : 'Play'}
              >
                {shownPlaying ? <PauseIcon size={26} /> : <PlayIcon size={26} />}
              </button>
              <button className="icon" onClick={() => (remoteView ? remoteCommand('next') : step(1))} aria-label="Next track">
                <NextIcon size={24} />
              </button>
              <button
                className="icon"
                style={{ position: 'relative' }}
                disabled={remoteView}
                aria-pressed={repeat !== 'off'}
                aria-label={repeat === 'off' ? 'Repeat off' : repeat === 'all' ? 'Repeat all' : 'Repeat one'}
                onClick={() => setRepeat(repeat === 'off' ? 'all' : repeat === 'all' ? 'one' : 'off')}
              >
                <RepeatIcon size={20} />
                {repeat === 'one' && <span className="badge">1</span>}
              </button>
            </div>
            <div className="seek">
              <span>{formatTime(shownTime)}</span>
              <input
                type="range"
                aria-label="Seek"
                min={0}
                max={shownDuration || 0}
                step={0.1}
                disabled={snapshot}
                value={Math.min(shownTime, shownDuration)}
                style={{ '--pct': `${shownDuration ? (Math.min(shownTime, shownDuration) / shownDuration) * 100 : 0}%` } as CSSProperties}
                onChange={(e) => {
                  const value = Number(e.target.value);
                  if (remoteView) {
                    // Show the move at once; send at most a few per second while dragging
                    setRemote((r) => r && { ...r, state: { ...r.state, positionMs: value * 1000 }, at: Date.now() });
                    if (Date.now() - lastSeekRef.current > 120) {
                      lastSeekRef.current = Date.now();
                      remoteCommand('seek', Math.round(value * 1000));
                    }
                    return;
                  }
                  if (!current || loadedRef.current !== current.id) return;
                  audioRef.current!.currentTime = value;
                  setTime(value);
                }}
                onPointerUp={(e) => remoteView && !snapshot && remoteCommand('seek', Math.round(Number(e.currentTarget.value) * 1000))}
              />
              <span>{formatTime(shownDuration)}</span>
            </div>
          </div>
          <div className="right-col">
            {radio && !remoteView && (
              <button
                className="icon"
                aria-pressed="true"
                aria-label="Stop radio"
                title="Radio is on. Click to stop"
                onClick={() => {
                  radioSeedRef.current = null;
                  setRadio(false);
                }}
              >
                <RadioIcon size={22} />
              </button>
            )}
            <DevicePicker devices={devices} activeId={activeId} myId={myId} onPick={transfer} />
            <Link className="icon button-link" href="/queue" aria-label="Open the queue" title="Queue">
              <QueueIcon size={22} />
            </Link>
          </div>
        </div>
      )}
    </PlayerContext.Provider>
  );
}
