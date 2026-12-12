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

`npm run samples` writes three original one-minute tracks to `samples/` for trying out uploads.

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

## Roadmap

- [x] Phase 0: repository, CI, schema, sign-up and sign-in
- [x] Phase 1: upload, FFmpeg to HLS, signed URLs, web player
- [x] Phase 2: likes, playlists, queue, history
- [x] Phase 3: search
- [ ] Phase 4: events, play counts, home feed, radio
- [ ] Phase 5: control one device from another

Audio used here must be your own, public domain or suitably licensed.
