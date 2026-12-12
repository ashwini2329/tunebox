import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';

// Original audio generated from sine waves, so there is nothing to license.
// Each artist has their own key; each track its own tune within it.
const artists = {
  'Neon Harbor': { root: 220, titles: ['City Lights', 'Midnight Run', 'Glass Streets'] },
  'Cloud Atlas Quartet': { root: 262, titles: ['Summer Rain', 'Slow Morning', 'Paper Boats'] },
  'Ember and Oak': { root: 196, titles: ['Campfire', 'Long Way Home', 'Winter Coats'] },
  'The Sine Waves': { root: 330, titles: ['Pure Tone', 'Beat Frequency', 'Standing Wave'] },
};
const SCALE = [1, 9 / 8, 5 / 4, 3 / 2, 5 / 3, 2]; // a major pentatonic scale
const NOTE_SECONDS = 0.45;
const TRACK_SECONDS = 45;

// A small repeatable generator, so that a tune is the same every time
const tune = (seed) => {
  let state = seed * 9301 + 49297;
  return Array.from({ length: 8 }, () => SCALE[(state = (state * 9301 + 49297) % 233280) % SCALE.length]);
};
const slug = (text) => text.toLowerCase().replace(/[^a-z0-9]+/g, '-');

mkdirSync('samples', { recursive: true });
const manifest = [];
let seed = 1;
for (const [artist, { root, titles }] of Object.entries(artists)) {
  for (const title of titles) {
    const notes = tune(seed++).map((ratio) => Math.round(root * ratio));
    const pick = notes.map((hz, i) => `eq(mod(floor(t/${NOTE_SECONDS}),${notes.length}),${i})*${hz}`).join('+');
    const tone = `0.4*sin(2*PI*(${pick})*t)*exp(-3*mod(t,${NOTE_SECONDS}))`;
    const file = `samples/${slug(artist)}--${slug(title)}.mp3`;
    execFileSync('ffmpeg', [
      '-y', '-v', 'error',
      '-f', 'lavfi', '-i', `aevalsrc='${tone}':d=${TRACK_SECONDS}:s=44100`,
      '-b:a', '128k', file,
    ]);
    manifest.push({ file, title, artist });
    console.log(file);
  }
}
writeFileSync('samples/manifest.json', JSON.stringify(manifest, null, 2));
