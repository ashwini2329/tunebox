// Downloads popular Creative Commons tracks from Jamendo and uploads them to a running API.
// Needs JAMENDO_CLIENT_ID in .env (free, from devportal.jamendo.com), the API and the worker running.
// For personal use: many of these tracks are non-commercial (CC BY-NC...), so do not publish the audio.
//
//   node --env-file=.env scripts/fetch-songs.mjs [--per-genre 5] [--hindi]
import { mkdirSync, existsSync, writeFileSync } from 'node:fs';
import { openAsBlob } from 'node:fs';

const clientId = process.env.JAMENDO_CLIENT_ID;
if (!clientId) throw new Error('Set JAMENDO_CLIENT_ID in .env (free key: devportal.jamendo.com)');
const i = process.argv.indexOf('--per-genre');
const perGenre = i > 0 ? Number(process.argv[i + 1]) : 5;

const hindi = process.argv.includes('--hindi');
const API = process.env.API_URL ?? 'http://localhost:4100/api/v1';
const email = process.env.SEED_EMAIL ?? 'demo@example.com';
const password = process.env.SEED_PASSWORD ?? 'correct-horse-battery';
// Each search is a list of Jamendo filters. Hindi mode uses the language filter (only these are marked Hindi) and the bollywood tag (added to the library, but kept off the Hindi shelf because a tag does not mean Hindi vocals).
const SEARCHES = hindi
  ? [{ q: 'lang=hi', language: 'hi' }, { q: 'tags=bollywood' }]
  : ['pop', 'rock', 'electronic', 'hiphop', 'jazz', 'classical', 'lounge', 'ambient'].map((g) => ({ q: `tags=${g}` }));

// Creative Commons URL -> the license values the API accepts
function licenseOf(url = '') {
  const m = /creativecommons\.org\/(?:licenses|publicdomain)\/([a-z-]+)\//.exec(url);
  const kind = m?.[1];
  if (kind === 'zero') return 'cc0';
  return kind && kind.startsWith('by') ? `cc-${kind}` : null;
}

let cookie = '';
async function call(path, init = {}) {
  const res = await fetch(`${API}${path}`, { ...init, headers: { ...init.headers, cookie } });
  const jar = res.headers.getSetCookie().map((c) => c.split(';')[0]);
  if (jar.length) cookie = jar.join('; ');
  return res;
}
const json = (body) => ({
  method: 'POST',
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify(body),
});

let res = await call('/auth/register', json({ email, password, displayName: 'Demo' }));
if (res.status === 409) res = await call('/auth/login', json({ email, password }));
if (!res.ok) throw new Error(`Could not sign in as ${email}: ${res.status}`);

const listed = async () => (await (await call('/tracks')).json()).tracks;
const have = new Set((await listed()).map((t) => `${t.title}|${t.artist}`));

mkdirSync('samples/jamendo', { recursive: true });
let uploaded = 0;
for (const { q, language } of SEARCHES) {
  const url =
    `https://api.jamendo.com/v3.0/tracks/?client_id=${clientId}&format=json&limit=${perGenre * 4}` +
    `&${q}&order=popularity_month&audiodlformat=mp32&boost=popularity_month`;
  const body = await (await fetch(url)).json();
  let taken = 0;
  for (const t of body.results ?? []) {
    if (taken >= perGenre) break;
    const license = licenseOf(t.license_ccurl);
    if (!license || !t.audiodownload || t.duration > 600) continue;
    if (have.has(`${t.name}|${t.artist_name}`)) continue;
    const audio = await fetch(t.audiodownload);
    if (!audio.ok) continue;
    const file = `samples/jamendo/${t.id}.mp3`;
    if (!existsSync(file)) writeFileSync(file, Buffer.from(await audio.arrayBuffer()));
    const form = new FormData();
    form.set('title', t.name.slice(0, 200));
    form.set('artist', t.artist_name.slice(0, 200));
    form.set('license', license);
    if (language) form.set('language', language);
    form.set('file', await openAsBlob(file), `${t.id}.mp3`);
    const up = await call('/tracks', { method: 'POST', body: form });
    if (!up.ok) {
      console.log(`Skipped "${t.name}": ${up.status}`);
      continue;
    }
    have.add(`${t.name}|${t.artist_name}`);
    taken++;
    uploaded++;
    console.log(`+ ${t.artist_name} - ${t.name} (${license})`);
  }
}
console.log(`Uploaded ${uploaded}. Waiting for processing…`);
for (let n = 0; n < 300; n++) {
  const tracks = await listed();
  if (!tracks.some((t) => t.status === 'PROCESSING')) {
    console.log(`Done. ${tracks.length} tracks, ${tracks.filter((t) => t.status === 'FAILED').length} failed.`);
    process.exit(0);
  }
  await new Promise((r) => setTimeout(r, 2000));
}
throw new Error('Processing did not finish in time. Is the worker running?');
