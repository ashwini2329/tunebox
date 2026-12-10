import { execFileSync } from 'node:child_process';
import { mkdirSync } from 'node:fs';

const melodies = {
  'morning-steps': [262, 330, 392, 523, 392, 330],
  'night-drive': [220, 262, 330, 294, 262, 196],
  'rain-loop': [349, 440, 523, 440, 392, 330],
};
const NOTE_SECONDS = 0.5;
const TRACK_SECONDS = 60;

mkdirSync('samples', { recursive: true });
for (const [name, notes] of Object.entries(melodies)) {
  const pick = notes.map((hz, i) => `eq(mod(floor(t/${NOTE_SECONDS}),${notes.length}),${i})*${hz}`).join('+');
  const tone = `0.4*sin(2*PI*(${pick})*t)*exp(-3*mod(t,${NOTE_SECONDS}))`;
  execFileSync('ffmpeg', [
    '-y', '-v', 'error',
    '-f', 'lavfi', '-i', `aevalsrc='${tone}':d=${TRACK_SECONDS}:s=44100`,
    '-b:a', '192k', `samples/${name}.mp3`,
  ]);
  console.log(`samples/${name}.mp3`);
}
