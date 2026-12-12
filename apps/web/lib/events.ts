import { api } from './api';

export type PlaybackEvent = {
  eventId: string;
  type: 'play' | 'skip';
  trackId: string;
  msPlayed: number;
  clientTime: string;
};

const KEY = 'tunebox.pending-events';
const BATCH = 50;

const read = (): PlaybackEvent[] => {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? '[]');
  } catch {
    return [];
  }
};
// Keeps the newest if a long offline stretch piles up
const write = (events: PlaybackEvent[]) => localStorage.setItem(KEY, JSON.stringify(events.slice(-500)));

let sending: Promise<void> | null = null;

/** Sends what is waiting, oldest first. Anything that fails stays queued for the next try. */
export function flush(): Promise<void> {
  sending ??= send().finally(() => (sending = null));
  return sending;
}

async function send() {
  for (;;) {
    const batch = read().slice(0, BATCH);
    if (!batch.length) return;
    try {
      await api('/events/batch', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ events: batch }),
      });
    } catch {
      return;
    }
    const sent = new Set(batch.map((e) => e.eventId));
    write(read().filter((e) => !sent.has(e.eventId)));
  }
}

/** Records a listen. Each event has its own ID, so sending one twice is harmless. */
export function report(event: Pick<PlaybackEvent, 'type' | 'trackId' | 'msPlayed'>) {
  write([...read(), { ...event, eventId: crypto.randomUUID(), clientTime: new Date().toISOString() }]);
  void flush();
}

/** For sign-out: nothing left over should be sent as the next person. */
export function discardPending() {
  localStorage.removeItem(KEY);
}
