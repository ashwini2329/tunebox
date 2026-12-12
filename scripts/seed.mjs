// Uploads the generated sample tracks (npm run samples) to a running API, as a demo account.
// Needs the API and the worker running. Safe to run again: tracks that exist are skipped.
import { openAsBlob, readFileSync } from 'node:fs';

const API = process.env.API_URL ?? 'http://localhost:4100/api/v1';
const email = process.env.SEED_EMAIL ?? 'demo@example.com';
const password = process.env.SEED_PASSWORD ?? 'correct-horse-battery';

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

const manifest = JSON.parse(readFileSync('samples/manifest.json', 'utf8'));

let res = await call('/auth/register', json({ email, password, displayName: 'Demo' }));
if (res.status === 409) res = await call('/auth/login', json({ email, password }));
if (!res.ok) throw new Error(`Could not sign in as ${email}: ${res.status}`);

const listed = async () => (await (await call('/tracks')).json()).tracks;
const have = new Set((await listed()).map((t) => `${t.title}|${t.artist}`));

let uploaded = 0;
for (const { file, title, artist } of manifest) {
  if (have.has(`${title}|${artist}`)) continue;
  const form = new FormData();
  form.set('title', title);
  form.set('artist', artist);
  form.set('license', 'own');
  form.set('file', await openAsBlob(file), file.split('/').pop());
  const up = await call('/tracks', { method: 'POST', body: form });
  if (!up.ok) throw new Error(`Upload of "${title}" failed: ${up.status} ${await up.text()}`);
  uploaded++;
}
console.log(`Uploaded ${uploaded}, skipped ${manifest.length - uploaded}. Waiting for processing…`);

for (let i = 0; i < 120; i++) {
  const tracks = await listed();
  if (!tracks.some((t) => t.status === 'PROCESSING')) {
    const failed = tracks.filter((t) => t.status === 'FAILED');
    console.log(`Done. ${tracks.length} tracks, ${failed.length} failed. Sign in as ${email} / ${password}.`);
    process.exit(failed.length ? 1 : 0);
  }
  await new Promise((r) => setTimeout(r, 1000));
}
throw new Error('Processing did not finish in time. Is the worker running?');
