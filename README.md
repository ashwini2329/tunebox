# Tunebox

A Spotify-style music streaming app, built as a portfolio project: a web-first modular monolith that runs on one machine.

The full design is in [docs/system-design.md](docs/system-design.md).

## Run it

Needs Node 22 or newer, Docker and FFmpeg (`brew install ffmpeg`).

```bash
npm install
cp .env.example .env    # then set JWT_SECRET (openssl rand -base64 48)
npm run db:up
npm run db:migrate
npm run dev:api         # API on http://localhost:4100, plus the transcode worker
npm run dev:web         # http://localhost:3100  (second terminal)
```

## Check it

```bash
npm run lint && npm run typecheck && npm test && npm run build
```

Tests use a separate `tunebox_test` database and `tunebox-test` bucket, created on first run. They need the containers running.

`npm run samples` writes twelve original 45-second tracks by four made-up artists to `samples/`. With the API and worker running, `npm run seed` uploads them as `demo@example.com` (password `correct-horse-battery`), which gives the home feed something to work with.

## Layout

| Path | Contents |
| --- | --- |
| `apps/api` | NestJS API, transcode worker, Prisma schema and migrations |
| `apps/web` | Next.js web app; proxies `/api` to the API |

## How sign-in works

- Passwords are hashed with Argon2id.
- A 15-minute access token and a 30-day refresh token are stored in `httpOnly` cookies.
- Each refresh token works once. Replaying an old one signs that device out.
- Sign-out revokes the refresh token; an already issued access token lasts until it expires.
- Sign-up and sign-in are rate limited per client IP, held in memory.

## How playback works

1. An upload (up to 100 MB, 20 minutes) is stored in MinIO and a job is put on a Redis queue.
2. The worker checks that the file really is audio, then FFmpeg encodes it to AAC at 48, 96, 160 and 320 kbps, cut into 6-second HLS segments.
3. To play a track the web app asks for a playback session and gets a manifest URL signed for that one track, valid for 4 hours.
4. The player (hls.js, or the browser's own HLS) fetches only the segments it needs, so seeking is quick.

The API serves the segments itself, standing in for a CDN. Loudness is measured at upload but not yet applied during playback.

Any signed-in user can upload unless `UPLOADER_EMAILS` is set in `.env`. Set it before sharing the app.

## Library

- Likes, playlists, listening history and the play queue are stored on the server, so they are there after signing in again.
- Playlist order uses fractional keys, so moving a track rewrites one row. Every edit names the version it was based on; a stale one gets `409`.
- A track counts as played after 30 seconds of listening, or half its length if shorter.
- Playlists are private. Sharing and collaboration are not built.

## How search works

- PostgreSQL does the matching with the `pg_trgm` extension: trigram indexes on track titles, artist names and playlist titles.
- A query matches text that contains it, text that is close to it (small misspellings), and text with two neighbouring letters swapped, which short words need.
- Exact text, then prefixes, then substrings rank above fuzzy matches.
- Results cover tracks, artists and your own playlists, with a filter for each. The search box suggests completions as you type.
- Not built: personal ranking, pagination of results, or a separate search engine. The design's OpenSearch would replace this at a much larger catalog.

## Look and feel

- A dark stage with an aurora background whose colour follows the track that is playing.
- Every track, playlist and artist gets generated cover art from its ID (six patterns, all in the same code), so nothing needs image files and the same item always looks the same.
- Album cards lean towards the pointer, the playing track shows an equalizer, the player has a spinning vinyl, and likes pop with a toast.
- A sidebar on desktop becomes a bottom tab bar and a compact player on phones. Motion is switched off for people who ask for reduced motion.

## Events, play counts, home feed and radio

- The player reports a **play** after 30 seconds of listening (half of a track shorter than a minute) and a **skip** when you move on before that. Each event has an ID made up by the browser, and unsent ones wait in local storage, so a retry cannot count twice.
- The API stores the event and an outbox row in one transaction. The worker's relay moves outbox rows to a Redis queue, and consumers update listening history and play counts. Each consumer records which events it has handled, so a repeat delivery does nothing. Events that keep failing stay in the queue for inspection.
- Home shows what you played recently, tracks made for you, what is trending this week and new uploads. "Made for you" comes from the artists you play and like, tracks that share playlists with them, and what is popular. It leaves out tracks you heard today, ranks down what you skip, and allows at most two tracks per artist.
- Radio ("Start radio" in a track's menu) fills the queue from one track: same artist, shared playlists, your taste and a few random picks. It tops itself up as you listen and never ends.
- Not built: a real fraud check (the API only checks that an event is plausible), country-based charts, and per-user listening features beyond these.

## Control one device from another

- Every tab or device holds a WebSocket to `/api/v1/connect`, opened with the sign-in cookie. The server checks the cookie and the page's origin (`WEB_ORIGINS`), so another website cannot listen in.
- Online devices are kept in Redis and shown in the device button in the player. Messages travel over Redis pub/sub, so any API instance can serve any device.
- One device is the player. It reports its track, position and queue when something changes and every 5 seconds. The others show it, move the progress bar on their own, and send commands: play, pause, next, previous, seek.
- Choosing a device in the picker moves playback there: the new device receives the queue and position and the old one pauses. Starting music on a device stops it everywhere else.
- Every message carries a number that only goes up, so a command sent twice or arriving late is ignored. A device that closes leaves its place saved, so another can pick it up.
- Each browser tab counts as a device, which makes it easy to try with two tabs.

## Real songs

`npm run fetch-songs` downloads popular Creative Commons tracks from [Jamendo](https://devportal.jamendo.com) (about five per genre; `-- --per-genre 10` for more). Add `-- --hindi` for independent Hindi artists, which appear on Home as "Hindi & Bollywood" (film and chart songs are commercial and cannot be fetched) and uploads them as `demo@example.com`. It needs a free `JAMENDO_CLIENT_ID` in `.env`, and the API and worker running. Tracks already added are skipped, and each track keeps its license.

Many of these are non-commercial (CC BY-NC...), which is fine for listening on your own machine. Do not publish the audio or host the app publicly with it. The downloads go to `samples/`, which git ignores.

## How it fits together

```mermaid
flowchart LR
  Browser["Browser<br/>Next.js app + hls.js"] -->|"/api (proxied)"| API
  Browser <-->|"WebSocket<br/>/api/v1/connect"| API
  subgraph API["NestJS API"]
    direction TB
    Auth & Library & Search & Discover & Devices & Media
  end
  API --> PG[("PostgreSQL<br/>data, outbox, pg_trgm")]
  API <--> Redis[("Redis<br/>queues, presence, pub/sub")]
  API --> MinIO[("MinIO<br/>uploads + HLS segments")]
  Redis --> Worker["Worker<br/>FFmpeg, outbox relay, consumers"]
  Worker --> PG
  Worker <--> MinIO
```

Upload to playback:

```mermaid
sequenceDiagram
  participant B as Browser
  participant A as API
  participant S as MinIO
  participant Q as Redis queue
  participant W as Worker
  B->>A: POST /tracks (audio file)
  A->>S: store original
  A->>Q: transcode job
  Q->>W: job
  W->>S: read original, write 4 AAC renditions as HLS
  W->>A: track becomes PUBLISHED (database)
  B->>A: POST /playback/sessions
  A-->>B: manifest URL signed for this track
  B->>A: GET master.m3u8, index.m3u8, init.mp4, seg_000.m4s
  A->>S: read segment (no database call)
  A-->>B: audio
```

Listening events (why a play is never counted twice):

```mermaid
flowchart LR
  P["Player<br/>event with browser-made ID"] -->|"POST /events/batch"| A[API]
  A -->|"one transaction"| T[("event row + outbox row")]
  T --> R["Relay<br/>outbox to queue"]
  R --> Q[BullMQ]
  Q --> C1["Consumer: history"]
  Q --> C2["Consumer: play counts"]
  C1 & C2 --> D[("processed_events<br/>skip repeats")]
```

## Measured numbers

`npm run loadtest` (`scripts/loadtest.mjs`) signs in as the demo user and drives the running API. These figures come from one Mac, with the databases in Docker and the API in Node dev mode: one API process, no CDN, no network delay, 45-second sample tracks. They show how the code behaves, not what a deployed system would do.

| What | Result |
| --- | --- |
| Time to first audio, one listener (authorize, manifest, rendition playlist, init and first segment) | p50 13 ms, p95 16 ms |
| 50 listeners starting tracks back to back for 15 s | about 870 starts per second, p50 52 ms, p95 92 ms, p99 111 ms, no failures |
| Home feed, 20 clients | 480 requests per second, p95 54 ms |
| Track list, 20 clients | 2,480 requests per second, p95 11 ms |
| Search, 20 clients | 1,230 requests per second, p95 25 ms |

Segments come from MinIO without touching PostgreSQL, which is why starting a track stays cheap. The home feed is the heaviest read because it runs several ranking queries; caching it per user for a minute would be the first fix.

## Record a demo

A two-minute recording shows most of the app. You need the API, worker and web app running and the demo data loaded (`npm run samples`, then `npm run seed`).

1. Open two browser windows side by side at `http://localhost:3100`. Each tab counts as its own device. Use a window of about 1280 by 800 so the sidebar shows.
2. In both, sign in as `demo@example.com` with `correct-horse-battery`. Turn off notifications and close other tabs.
3. Start the recording (macOS: Shift-Command-5, choose a region, then Record). Aim for under two minutes.
4. **Home (20 s):** show the aurora and the shelves, then play a track from "Made for you". The background colour follows the track.
5. **Search (15 s):** type a misspelling, such as `nigth`, and show the suggestions and the filters.
6. **Library (20 s):** like a track, add it to a playlist, drag it to a new position, and open Queue.
7. **Radio (10 s):** open a track's menu and choose "Start radio". The queue fills and keeps going.
8. **Two devices (40 s):** with music playing in window A, open the device button in window B. Pause and skip from B and watch A react. Then pick B in A's device list, and show playback moving over at the same position while A pauses.
9. Stop the recording. Trim the start and end, and export as MP4 or a GIF under 10 MB for the repository page.
10. Pause the music before you close the windows.

Put the file in `docs/` and link it from the top of this README.

## Roadmap

- [x] Phase 0: repository, CI, schema, sign-up and sign-in
- [x] Phase 1: upload, FFmpeg to HLS, signed URLs, web player
- [x] Phase 2: likes, playlists, queue, history
- [x] Phase 3: search
- [x] Phase 4: events, play counts, home feed, radio
- [x] Phase 5: control one device from another

Audio used here must be your own, public domain or suitably licensed.
