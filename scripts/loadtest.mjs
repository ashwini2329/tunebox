// Measures a running API: how long until the first audio bytes arrive, and how it holds up
// under many listeners at once. Needs the API running and `npm run seed` done.
//
//   node scripts/loadtest.mjs [--users 50] [--seconds 20]
import { performance } from 'node:perf_hooks';

const arg = (name, fallback) => {
  const i = process.argv.indexOf(`--${name}`);
  return i > 0 ? Number(process.argv[i + 1]) : fallback;
};
const USERS = arg('users', 50);
const SECONDS = arg('seconds', 20);
const API = process.env.API_URL ?? 'http://localhost:4100';
const email = process.env.SEED_EMAIL ?? 'demo@example.com';
const password = process.env.SEED_PASSWORD ?? 'correct-horse-battery';

const res0 = await fetch(`${API}/api/v1/auth/login`, {
  method: 'POST',
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify({ email, password }),
});
if (!res0.ok) throw new Error(`Sign-in failed (${res0.status}). Run npm run seed first.`);
const cookie = res0.headers.getSetCookie().map((c) => c.split(';')[0]).join('; ');
const get = (path, init = {}) =>
  fetch(`${API}${path}`, { ...init, headers: { ...init.headers, cookie } });

const { tracks } = await (await get('/api/v1/tracks')).json();
const ready = tracks.filter((t) => t.status === 'PUBLISHED');
if (!ready.length) throw new Error('No published tracks. Run npm run seed.');

const ms = async (fn) => {
  const t = performance.now();
  const out = await fn();
  return [performance.now() - t, out];
};
const pct = (xs, p) => {
  const s = [...xs].sort((a, b) => a - b);
  return s.length ? s[Math.min(s.length - 1, Math.floor((p / 100) * s.length))] : NaN;
};
const fmt = (n) => (Number.isFinite(n) ? n.toFixed(1) : '-');

/** What a player does before sound: authorize, manifest, rendition playlist, init, first segment. */
async function startTrack(track) {
  const steps = {};
  const t0 = performance.now();
  let [t, r] = await ms(() =>
    get('/api/v1/playback/sessions', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ trackId: track.id }),
    }),
  );
  if (!r.ok) throw new Error(`session ${r.status}`);
  steps.session = t;
  const { manifestUrl } = await r.json();
  const base = manifestUrl.slice(0, manifestUrl.lastIndexOf('/') + 1);

  let text;
  [t, text] = await ms(async () => {
    const m = await get(manifestUrl);
    if (!m.ok) throw new Error(`manifest ${m.status}`);
    return m.text();
  });
  steps.manifest = t;
  // The player starts on the lowest rendition and moves up once it has measured the network
  const rendition = text.split('\n').find((l) => l.endsWith('index.m3u8'));

  let list;
  [t, list] = await ms(async () => {
    const m = await get(base + rendition);
    if (!m.ok) throw new Error(`playlist ${m.status}`);
    return m.text();
  });
  steps.playlist = t;
  const dir = rendition.slice(0, rendition.lastIndexOf('/') + 1);
  const init = /URI="([^"]+)"/.exec(list)?.[1];
  const segment = list.split('\n').find((l) => l.endsWith('.m4s'));

  [t] = await ms(async () => {
    const [a, b] = await Promise.all([get(base + dir + init), get(base + dir + segment)]);
    if (!a.ok || !b.ok) throw new Error(`segment ${a.status}/${b.status}`);
    await Promise.all([a.arrayBuffer(), b.arrayBuffer()]);
  });
  steps.firstBytes = t;
  steps.total = performance.now() - t0;
  return steps;
}

// 1. Time to first audio, one listener, cold then warm
const alone = [];
for (let i = 0; i < 30; i++) alone.push(await startTrack(ready[i % ready.length]));
const col = (rows, key) => rows.map((r) => r[key]);
console.log(`\nOne listener, ${alone.length} starts (ms)`);
for (const key of ['session', 'manifest', 'playlist', 'firstBytes', 'total']) {
  console.log(
    `  ${key.padEnd(10)} p50 ${fmt(pct(col(alone, key), 50)).padStart(6)}  p95 ${fmt(pct(col(alone, key), 95)).padStart(6)}`,
  );
}

// 2. Many listeners at once, each starting tracks back to back
const lat = [];
let errors = 0;
const stopAt = performance.now() + SECONDS * 1000;
await Promise.all(
  Array.from({ length: USERS }, async (_, u) => {
    for (let i = u; performance.now() < stopAt; i++) {
      try {
        lat.push((await startTrack(ready[i % ready.length])).total);
      } catch {
        errors++;
      }
    }
  }),
);
console.log(`\n${USERS} listeners for ${SECONDS}s`);
console.log(`  track starts   ${lat.length} (${(lat.length / SECONDS).toFixed(1)}/s), ${errors} failed`);
console.log(
  `  time to audio  p50 ${fmt(pct(lat, 50))}  p95 ${fmt(pct(lat, 95))}  p99 ${fmt(pct(lat, 99))} ms`,
);

// 3. Pages that hit the database
for (const path of ['/api/v1/home', '/api/v1/tracks', '/api/v1/search?q=night']) {
  const xs = [];
  let bad = 0;
  const end = performance.now() + 5000;
  await Promise.all(
    Array.from({ length: 20 }, async () => {
      while (performance.now() < end) {
        const [t, r] = await ms(() => get(path).then(async (x) => (await x.arrayBuffer(), x)));
        if (r.ok) xs.push(t);
        else bad++;
      }
    }),
  );
  console.log(
    `\n${path}  20 clients, 5s: ${(xs.length / 5).toFixed(0)} req/s, p50 ${fmt(pct(xs, 50))}  p95 ${fmt(pct(xs, 95))}  p99 ${fmt(pct(xs, 99))} ms, ${bad} failed`,
  );
}
