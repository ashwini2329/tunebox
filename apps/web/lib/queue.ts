import type { Track } from './api';

/** The queue as plain data, so that its rules are easy to read and test. */
export type Queue = { tracks: Track[]; index: number };

export const MAX_QUEUE = 500;
export const emptyQueue: Queue = { tracks: [], index: 0 };

const without = (queue: Queue, id: string): Queue => {
  const before = queue.tracks.slice(0, queue.index).filter((t) => t.id === id).length;
  const tracks = queue.tracks.filter((t) => t.id !== id);
  return { tracks, index: Math.max(0, Math.min(queue.index - before, tracks.length - 1)) };
};

/** Start playing a track from a list: the list becomes the queue. */
export function fromList(list: Track[], track: Track): Queue {
  const at = Math.max(0, list.findIndex((t) => t.id === track.id));
  const start = Math.max(0, at - MAX_QUEUE + 1);
  return { tracks: list.slice(start, start + MAX_QUEUE), index: at - start };
}

/** Put a track right after the current one ("next") or at the end. It appears only once. */
export function insert(queue: Queue, track: Track, where: 'next' | 'end'): Queue {
  if (queue.tracks[queue.index]?.id === track.id) return queue;
  const base = without(queue, track.id);
  const at = where === 'next' && base.tracks.length ? base.index + 1 : base.tracks.length;
  const tracks = [...base.tracks];
  tracks.splice(at, 0, track);
  return { tracks: tracks.slice(0, MAX_QUEUE), index: base.index };
}

export const remove = without;

export function move(queue: Queue, from: number, to: number): Queue {
  // Only what is still to come can be reordered
  if (from <= queue.index || to <= queue.index || to >= queue.tracks.length) return queue;
  const tracks = [...queue.tracks];
  tracks.splice(to, 0, ...tracks.splice(from, 1));
  return { ...queue, tracks };
}

/** Shuffles what is still to come; what has played stays where it is. */
export function shuffleUpcoming(queue: Queue, random = Math.random): Queue {
  const upcoming = queue.tracks.slice(queue.index + 1);
  for (let i = upcoming.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [upcoming[i], upcoming[j]] = [upcoming[j], upcoming[i]];
  }
  return { ...queue, tracks: [...queue.tracks.slice(0, queue.index + 1), ...upcoming] };
}
