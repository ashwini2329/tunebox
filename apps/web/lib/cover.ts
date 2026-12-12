/** Small helpers that turn any text into a repeatable colour scheme and shapes. */

export function hash(text: string): number {
  let h = 2166136261;
  for (const char of text) {
    h ^= char.codePointAt(0)!;
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/** A seeded random number generator: the same seed always gives the same numbers. */
export function random(seed: number): () => number {
  let state = seed | 0;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const hueOf = (seed: string) => hash(seed) % 360;

/** Five bright colours and a dark one, all tuned from one starting hue. */
export function palette(seed: string) {
  const hue = hueOf(seed);
  const color = (shift: number, saturation = 88, lightness = 60) => `hsl(${(hue + shift) % 360} ${saturation}% ${lightness}%)`;
  return {
    hue,
    ink: `hsl(${(hue + 235) % 360} 55% 13%)`,
    a: color(0),
    b: color(40, 94, 64),
    c: color(165, 80, 58),
    d: color(205, 92, 68),
    e: color(300, 86, 64),
  };
}
