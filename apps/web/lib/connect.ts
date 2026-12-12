import type { Track } from './api';

export type RemoteState = {
  trackId: string | null;
  positionMs: number;
  playing: boolean;
  repeat: 'off' | 'all' | 'one';
  index: number;
  /** Sent only when the queue changed; keep the last one otherwise. */
  queue?: Track[];
};
export type Command = 'play' | 'pause' | 'toggle' | 'next' | 'prev' | 'seek';
export type DeviceInfo = { id: string; name: string };

export type ServerMessage =
  | { type: 'devices'; devices: DeviceInfo[]; activeId: string | null }
  | { type: 'state'; from: string | null; state: RemoteState | null }
  | { type: 'command'; cmd: Command; positionMs?: number; from: string }
  | { type: 'take'; from: string; state: (RemoteState & { queue: Track[] }) | null }
  | { type: 'error'; code: string; device?: string };

export type ClientMessage =
  | { type: 'state'; state: RemoteState }
  | { type: 'command'; to: string; cmd: Command; positionMs?: number }
  | { type: 'transfer'; to: string };

function browserName() {
  const ua = navigator.userAgent;
  const browser = /Edg\//.test(ua) ? 'Edge' : /Firefox\//.test(ua) ? 'Firefox' : /Chrome\//.test(ua) ? 'Chrome' : /Safari\//.test(ua) ? 'Safari' : 'Browser';
  const system = /iPhone|iPad/.test(ua) ? 'iPhone' : /Android/.test(ua) ? 'Android' : /Mac/.test(ua) ? 'Mac' : /Windows/.test(ua) ? 'Windows' : /Linux/.test(ua) ? 'Linux' : '';
  return system ? `${browser} on ${system}` : browser;
}

/** Each tab is its own device, and keeps its identity across reloads. */
export function thisDevice(): DeviceInfo {
  let id = sessionStorage.getItem('tunebox.device-id');
  if (!id) {
    id = crypto.randomUUID();
    sessionStorage.setItem('tunebox.device-id', id);
  }
  return { id, name: `${browserName()} · ${id.slice(0, 3).toUpperCase()}` };
}

// Messages carry an ever-growing number, so the server can drop repeats and late ones.
// It starts from the clock, so a reloaded page continues above the old one.
let seq = Date.now();

const wsBase = () => process.env.NEXT_PUBLIC_WS_URL ?? `${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.hostname}:4100`;

/** A WebSocket to the device service that reconnects by itself. */
export class Connection {
  private ws?: WebSocket;
  private stopped = false;
  private retry = 0;
  private timers: ReturnType<typeof setTimeout>[] = [];
  private ping?: ReturnType<typeof setInterval>;

  constructor(
    private readonly device: DeviceInfo,
    private readonly onMessage: (message: ServerMessage) => void,
    private readonly onOpen: () => void,
    /** Runs before each reconnect, e.g. to renew an expired sign-in. */
    private readonly beforeRetry?: () => Promise<unknown>,
  ) {}

  start() {
    this.stopped = false;
    const url = `${wsBase()}/api/v1/connect?device=${this.device.id}&name=${encodeURIComponent(this.device.name)}`;
    const ws = (this.ws = new WebSocket(url));
    ws.onopen = () => {
      this.retry = 0;
      this.onOpen();
      this.ping = setInterval(() => ws.readyState === WebSocket.OPEN && ws.send('{"type":"ping"}'), 15_000);
    };
    ws.onmessage = (event) => {
      try {
        this.onMessage(JSON.parse(event.data as string) as ServerMessage);
      } catch {
        // not ours
      }
    };
    ws.onclose = () => {
      clearInterval(this.ping);
      if (this.stopped) return;
      // Wait longer after each failure, up to 30 seconds
      const wait = Math.min(30_000, 1000 * 2 ** this.retry++);
      this.timers.push(
        setTimeout(() => {
          void (this.beforeRetry?.() ?? Promise.resolve()).catch(() => undefined).then(() => !this.stopped && this.start());
        }, wait),
      );
    };
  }

  send(message: ClientMessage) {
    if (this.ws?.readyState !== WebSocket.OPEN) return false;
    this.ws.send(JSON.stringify({ ...message, seq: ++seq }));
    return true;
  }

  stop() {
    this.stopped = true;
    clearInterval(this.ping);
    this.timers.forEach(clearTimeout);
    this.ws?.close();
  }
}
