# Music Streaming App: System Design

Written 8 December 2026

## Summary

This is a design for an on-demand music streaming service like Spotify or YouTube Music, sized for 10 million daily active users and a 100 million track catalog. These are planning assumptions, so change them to match your target.

The design rests on six decisions:

1. **Audio never passes through application servers.** Clients fetch encrypted segments from a CDN backed by object storage.
2. **Control plane and data plane are separate.** APIs decide what a user may play; the CDN delivers the bytes.
3. **Start as a modular monolith, then split.** Module boundaries match the future services, so extraction is mechanical.
4. **PostgreSQL is the source of truth.** Search, cache, feeds and analytics are derived and can be rebuilt.
5. **Every listen is an event.** One durable event stream feeds play counts, recommendations, analytics and royalties.
6. **Playback degrades last.** If search or recommendations fail, music keeps playing.

This is a portfolio project, so the large-scale figures are a design exercise. The portfolio build scope below says what to actually build.

## Portfolio build scope

Build a web-first modular monolith that runs on one machine and shows real streaming, search, sync and event processing.

| Area | Build | Describe in this design only |
| --- | --- | --- |
| Platform | Responsive web app | Native mobile, TV and car clients |
| Backend | One NestJS app plus background workers | Separate services and gRPC |
| Audio | A few hundred licensed or own tracks, FFmpeg to HLS | Label feeds and fingerprinting |
| Delivery | MinIO with signed URLs | Multiple CDNs |
| Protection | Signed URLs, optionally HLS AES-128 | Commercial multi-DRM |
| Data | PostgreSQL and Redis | Sharding, ScyllaDB, ClickHouse |
| Search | PostgreSQL full text with trigram | OpenSearch |
| Events | Outbox and BullMQ, idempotent consumers | Kafka and Flink |
| Recommendations | Co-occurrence and popularity | Learned ranking models |
| Payments | Test mode only, if built | Real billing and royalties |
| Hosting | Docker Compose locally, a temporary tunnel for demos | Multi-zone and multi-region |

Roadmap phases 0 to 4 make a complete portfolio piece. Add multi-device control from phase 5 as the standout feature; treat the rest as optional.

To show the work, record a short demo, include the architecture diagrams in the README, and publish measured time to first audio and load test results.

## Requirements

### Functional

| Area | Capability | Priority |
| --- | --- | --- |
| Account | Sign up and sign in (email, Google, Apple), profile, device list | P0 |
| Catalog | Browse artists, albums, tracks, genres | P0 |
| Playback | Play, pause, seek, skip, queue, shuffle, repeat, gapless | P0 |
| Search | Typo-tolerant search with autocomplete across all entities | P0 |
| Library | Like tracks, save albums, follow artists | P0 |
| Playlists | Create, edit, reorder, share | P0 |
| Discovery | Home feed, daily mixes, radio from a seed track | P1 |
| Offline | Download for offline play (premium) | P1 |
| Multi-device | Resume across devices, control one device from another | P1 |
| Subscriptions | Free tier with ads, premium, family and student plans | P1 |
| Creators | Upload portal for labels and artists, release scheduling, stats | P1 |
| Social | Follow users, collaborative playlists, activity | P2 |
| Extras | Synced lyrics, podcasts, music videos | P2 |

### Non-functional

| Quality | Target |
| --- | --- |
| Time to first audio | Under 500 ms at p95 on broadband and 4G |
| Rebuffering | Under 0.5% of listening time |
| Playback availability | 99.99% (about 52 minutes down per year) |
| Other API availability | 99.9% |
| API latency | p95 under 200 ms; search suggestions under 100 ms |
| Durability | 99.999999999% for audio masters |
| Consistency | Strong for payments, entitlements and playlist edits; eventual (seconds) for counts, search and feeds |
| Reach | Global users, content restricted by country |

### Out of scope for version 1

- Live audio rooms and live streaming
- User-to-user chat
- A self-built CDN or ad exchange
- Music creation or editing tools

## Scale and capacity estimates

Bandwidth dominates: about 1 PB of audio leaves the CDN each day, while the application APIs are a moderate-sized web workload.

### Assumptions

- 50 million monthly and 10 million daily active users
- 90 minutes of listening per daily user per day
- Average track length of 3.5 minutes and average delivered bitrate of 160 kbps
- Catalog of 100 million tracks
- Peak concurrency 2.5 times the average; peak request rate 3 times the average

### Estimates

| Measure | Calculation | Result |
| --- | --- | --- |
| Plays per day | 10M users × 90 min ÷ 3.5 min | \~260M |
| Plays per second | 260M ÷ 86,400 | \~3,000 average, \~9,000 peak |
| Concurrent streams | 10M × 90 ÷ 1,440 min | \~625K average, \~1.5M peak |
| Egress bandwidth | Streams × 160 kbps | \~100 Gbps average, \~250 Gbps peak |
| Egress volume | 10M × 5,400 s × 20 KB/s | \~1.1 PB per day, \~32 PB per month |
| API requests | 10M × 200 per day | \~23K RPS average, \~70K peak |
| Playback events | 260M plays × 10 events | \~2.6B per day, \~30K/s average |
| Raw event volume | 2.6B × 1 KB | \~2.6 TB per day before compression |

### Storage

| Data | Calculation | Size |
| --- | --- | --- |
| Streaming renditions (48, 96, 160, 320 kbps) | 624 kbps × 210 s ≈ 16 MB × 100M | \~1.6 PB |
| Lossless masters (FLAC) | \~25 MB × 100M | \~2.5 PB |
| Catalog metadata | 100M × 2 KB | \~200 GB |
| User profiles and settings | 100M accounts × 10 KB | \~1 TB |
| Playlist entries | 500M playlists × 50 tracks × 50 B | \~1.3 TB |
| Listening history | 260M × 100 B per day | \~26 GB per day, \~9.5 TB per year |

Storage figures exclude replication and indexes. At an assumed $0.005 to $0.02 per GB, CDN egress alone costs roughly $160K to $640K a month. Codec efficiency and client caching therefore matter more than server tuning.

## High-level architecture

The system splits into a data plane that moves audio bytes and a control plane that decides who may play what.

```mermaid
flowchart TB
  clients["Clients: iOS, Android, web, desktop, TV, car, speakers"]
  cdn["CDN: encrypted segments, images"]
  gateway["API gateway: TLS, auth, rate limits, routing"]
  storage[("Object storage: masters and renditions")]
  ingest["Ingestion pipeline: transcode, package, encrypt"]
  services["Application services: identity, catalog, playback, library, search,<br/>recommendations, billing, device sync, creator portal"]
  data[("PostgreSQL, Redis, OpenSearch,<br/>ScyllaDB or Cassandra, ClickHouse")]
  events["Event stream (Kafka): plays, skips, likes, catalog changes"]
  processors["Stream processors: counts, features, royalties"]

  clients <-->|audio, artwork| cdn
  clients <-->|HTTPS and WebSocket| gateway
  ingest --> storage --> cdn
  gateway --> services
  services <--> data
  services --> events --> processors
```

Services read and write the data stores and publish events. Processors consume those events and write derived results back to the stores.

| Plane | Carries | Scales by | If it fails |
| --- | --- | --- | --- |
| Data plane | Audio segments, artwork | CDN capacity and cache hit rate | Playback stops, so use two CDNs |
| Control plane | Auth, metadata, playback grants, library | Stateless replicas | Cached and downloaded music still plays |
| Event plane | Plays, skips, likes, catalog changes | Partitions and consumers | Events buffer on the client and replay later |

## Client architecture and core services

Clients own playback and keep working through brief network loss; services stay stateless so any replica can answer any request.

### Client layers

| Layer | Responsibility |
| --- | --- |
| UI | Screens, mini-player, lock-screen and notification controls |
| State | Queue, current track, library snapshot, optimistic updates |
| Player engine | Adaptive bitrate, buffering, gapless, crossfade, loudness normalization (ExoPlayer on Android, AVPlayer or AVAudioEngine on iOS, Media Source Extensions on web) |
| Cache and downloads | Encrypted segment cache with LRU eviction, separate pinned downloads |
| Local database | SQLite or IndexedDB for library, playlists, pending writes |
| Sync and telemetry | Delta sync, event batching, retry with backoff |

The player prefetches the first 10 seconds of the next queue item. This makes skips and track changes feel instant.

### Services

| Service | Owns | Key behaviour |
| --- | --- | --- |
| API gateway / BFF | Nothing | Token checks, rate limits, response shaping per client type |
| Identity | Users, credentials, devices, sessions | OAuth 2.1 and OpenID Connect, short-lived access tokens |
| Catalog | Artists, albums, tracks, rights windows | Read-heavy, aggressively cached |
| Playback | Playback grants, stream sessions | Checks plan and country, returns signed manifest URLs |
| Library and playlists | Likes, follows, playlists | Versioned edits, change log for sync |
| Search | Search index | Autocomplete, ranking, personal boost |
| Recommendations | Feeds, mixes, radio | Serves precomputed lists and re-ranks live |
| Billing | Plans, subscriptions, entitlements | Payment provider webhooks, idempotent state machine |
| Device sync | Presence, remote control | WebSocket fan-out between a user's devices |
| Creator portal | Uploads, releases, creator stats | Starts the ingestion pipeline |
| Notifications | Templates, preferences | Push and email from events |
| Ads | Ad decisions for free tier | Integrates a third-party ad server |

### Communication rules

- Clients use REST over HTTPS; WebSocket only for device sync and live state.
- Services call each other with gRPC, with deadlines, bounded retries and circuit breakers.
- State changes publish events through a transactional outbox, so a database write and its event cannot diverge.
- Each service owns its tables. No service reads another service's database.

## Audio ingestion pipeline

Ingestion is an asynchronous, restartable workflow that turns one uploaded master into encrypted, streamable renditions.

```mermaid
flowchart TB
  upload["1. Resumable upload to raw bucket"] --> validate["2. Validate format and audio quality"]
  validate -->|invalid| reject["Reject with reasons"]
  validate --> rights["3. Fingerprint and rights check"]
  rights -->|conflict| review["Manual review queue"]
  rights --> transcode["Transcode: 4 bitrates + lossless"]
  rights --> loudness["Loudness: normalization gain"]
  rights --> features["Audio features: tempo, embeddings"]
  rights --> artwork["Artwork: resize variants"]
  transcode --> package["4. Segment, package and encrypt"]
  loudness --> package
  features --> package
  artwork --> package
  package --> store["5. Write to origin and catalog (hidden until release)"]
  store --> release["6. Release: index and pre-warm CDN"]
```

### Renditions

| Quality | Codec and bitrate | Used for |
| --- | --- | --- |
| Low | HE-AAC 48 kbps | Weak networks, data saver |
| Normal | AAC 96 kbps | Mobile default |
| High | AAC 160 kbps | Wi-Fi default |
| Very high | AAC 320 kbps | Premium |
| Lossless (optional) | FLAC | Premium add-on; adds storage and egress beyond the estimates |

AAC is chosen because every target platform plays it. Opus saves bandwidth and can be added later where clients support it.

### Workflow rules

- A workflow engine (Temporal or AWS Step Functions) tracks each step and retries failures.
- Every step is idempotent and keyed by track ID plus content hash, so reruns are safe.
- Segments are 4 to 10 seconds of fragmented MP4, served with both HLS and DASH manifests.
- Files are immutable. A re-upload creates a new version and a new path, which avoids CDN purges.
- Bulk label deliveries (DDEX feeds) use a lower-priority queue so they cannot delay single releases.

## Playback and streaming

Playback needs one authorization round trip, after which audio comes straight from the nearest CDN edge.

```mermaid
sequenceDiagram
  participant P as Player
  participant G as API gateway
  participant S as Playback
  participant C as CDN
  participant E as Event stream
  P->>G: 1. Play track
  G->>S: 2. Verified user
  Note over S: 3. Check plan, country rights, concurrent stream limit
  S-->>P: 4. Signed manifest URL and session ID
  P->>C: 5. Get manifest
  C-->>P: 6. Manifest with bitrates
  P->>S: 7. Request DRM license
  S-->>P: 8. License with decryption key
  loop each segment
    P->>C: 9. Get next segment
    C-->>P: 10. Encrypted segment
  end
  P->>E: 11. Batched play events, sent via the API
```

### Time-to-first-audio budget (500 ms)

| Step | Budget | How to hit it |
| --- | --- | --- |
| Playback grant | 120 ms | Entitlements and rights cached in Redis; grants prefetched for queued tracks |
| Manifest fetch | 60 ms | Edge cache, or inline the manifest in the grant |
| License | 100 ms | Fetch ahead for queued tracks |
| First segment | 150 ms | Short first segment, low starting bitrate |
| Decode and start | 70 ms | Warm player instance |

### Playback behaviour

- **Adaptive bitrate:** choose by buffer level and measured throughput; step down fast, step up slowly.
- **Buffer:** start after about 2 seconds are buffered, then fill 30 seconds ahead.
- **Signed URLs:** valid for a few hours and scoped to one track path. The CDN verifies them at the edge, with no call to the origin.
- **Concurrent streams:** the playback service keeps a heartbeat lease per account in Redis. A new device takes over or is refused, by plan.
- **Failover:** the grant lists a primary and a secondary CDN, and the player switches on repeated errors.
- **Counting a play:** a play counts after 30 seconds of listening, validated server-side against the stream session.

## Data model and storage

PostgreSQL holds the facts; every other store is chosen for one access pattern and can be rebuilt.

### Store choices

| Store | Holds | Why |
| --- | --- | --- |
| PostgreSQL | Users, catalog, playlists, subscriptions | Transactions, constraints, joins |
| Redis | Sessions, hot metadata, rate limits, queues, presence | Sub-millisecond reads |
| OpenSearch | Search documents | Full text, typo tolerance, ranking |
| ScyllaDB or Cassandra | Listening history, precomputed feeds | High write rate, reads by user key |
| ClickHouse or BigQuery | Analytics, royalty inputs | Large scans and aggregations |
| Object storage | Masters, segments, artwork, data lake | Cheap, durable, CDN origin |
| Vector index (pgvector or Qdrant) | Track and user embeddings | Nearest-neighbour candidates |

### Core relational schema

```sql
users(id, email UNIQUE, display_name, country, birth_date, created_at, deleted_at)
devices(id, user_id, platform, name, last_seen_at)
artists(id, name, bio, image_key, verified)
albums(id, title, type, release_at, label_id, cover_key)
tracks(id, album_id, title, duration_ms, isrc, explicit, disc_no, track_no, status)
track_artists(track_id, artist_id, role, position)
track_assets(track_id, version, codec, bitrate, manifest_key, key_id, loudness_db)
track_rights(track_id, country, starts_at, ends_at, tiers)
playlists(id, owner_id, title, visibility, collaborative, version, updated_at)
playlist_items(id, playlist_id, track_id, position_key, added_by, added_at)
playlist_collaborators(playlist_id, user_id, role)
library_items(user_id, item_type, item_id, added_at, removed_at)
plans(id, code, price_minor, currency, country, max_streams, features)
subscriptions(id, user_id, plan_id, status, period_end, provider_ref)
entitlements(user_id, feature, valid_until)
outbox(id, aggregate_id, event_type, payload, created_at, published_at)
```

### High-volume tables (wide-column store)

| Table | Partition key | Sort key | Answers |
| --- | --- | --- | --- |
| listening\_history | user\_id, month | played\_at descending | Recently played |
| home\_feed | user\_id | section, rank | Home screen |
| playback\_position | user\_id | item\_id | Resume podcasts and long tracks |

### Design notes

- IDs are time-sortable (UUIDv7), so they index well and are generated without coordination.
- Playlist order uses fractional keys (`position_key`). Moving a track updates one row.
- Rights are rows per country and time window, checked at playback and filtered in search.
- Shard user-owned data by `user_id` and playlists by `playlist_id` once one primary is not enough. The catalog stays unsharded with read replicas.

## API design

The public API is versioned REST with cursor pagination, idempotent writes and one error shape.

| Method and path | Purpose |
| --- | --- |
| `POST /v1/auth/token` | Exchange or refresh tokens |
| `GET /v1/me` | Profile, plan, entitlements |
| `GET /v1/artists/{id}` | Artist page |
| `GET /v1/albums/{id}` | Album with tracks |
| `GET /v1/tracks?ids=` | Batch track metadata |
| `GET /v1/search?q=&types=&cursor=` | Search |
| `GET /v1/search/suggest?q=` | Autocomplete |
| `POST /v1/playback/sessions` | Get a playback grant |
| `POST /v1/playback/licenses` | Get a DRM license |
| `POST /v1/events:batch` | Upload playback events |
| `GET /v1/me/library?since=` | Delta sync of the library |
| `PUT /v1/me/library/{type}/{id}` | Like, save or follow |
| `POST /v1/playlists` | Create a playlist |
| `PATCH /v1/playlists/{id}/items` | Add, remove, move, with base version |
| `GET /v1/home` | Personalized home sections |
| `GET /v1/radio?seed=` | Endless queue from a seed |
| `POST /v1/subscriptions` | Start checkout |
| `WS /v1/connect` | Device presence and remote control |

### Example: playback grant

```json
POST /v1/playback/sessions
{ "trackId": "trk_123", "deviceId": "dev_9", "quality": "auto" }

200 OK
{
  "sessionId": "ps_789",
  "manifestUrls": ["https://cdn-a.example.com/...", "https://cdn-b.example.com/..."],
  "licenseUrl": "/v1/playback/licenses",
  "loudnessGainDb": -6.2,
  "expiresAt": "2026-12-08T18:00:00Z"
}
```

### Conventions

- Errors: `{ "error": { "code", "message", "requestId" } }`. A 403 distinguishes `plan_required` from `not_available_in_country`.
- Writes accept an `Idempotency-Key` header.
- Playlist edits send the version they were based on; a stale version returns 409.
- Catalog responses carry ETags and `Cache-Control`.
- Rate limits are per user and per IP, returning 429 with `Retry-After`.

## Search and recommendations

Both retrieve a broad candidate set cheaply, then rank a small one carefully.

### Search

- Catalog changes flow from the outbox through Kafka into OpenSearch, usually within seconds.
- Separate indexes cover tracks, albums, artists and playlists, with fields for aliases, transliterations and lyrics.
- Autocomplete uses edge n-grams or a completion index, with popular queries cached at the edge.
- Ranking combines text match, popularity, freshness and the user's own history.
- Country and explicit-content filters apply inside the query.
- Reindexing builds a new index and switches an alias, with no downtime.
- Later: semantic and mood queries ("rainy night lo-fi") using embeddings alongside keyword search.

### Recommendation stages

1. **Candidate generation:** collaborative filtering, track co-occurrence in playlists, audio-embedding neighbours, new releases from followed artists, trending by country. Yields about 1,000 tracks.
2. **Filtering:** remove unavailable, blocked and recently overplayed tracks.
3. **Ranking:** a model predicts completion, save and skip probability.
4. **Re-ranking:** limit repeats per artist, mix familiar with new, apply context such as time of day and device.

| Surface | Computed | Freshness |
| --- | --- | --- |
| Weekly discovery mix | Batch | Weekly |
| Daily mixes | Batch | Daily |
| Home screen | Batch candidates, online ranking | Per visit |
| Radio and autoplay | Online | Reacts to each skip |
| Similar artists and tracks | Batch | Daily |

New users pick a few artists at sign-up, then see country trends until they have history. New tracks rely on audio features and artist relationships until they collect plays.

Measure with offline recall and ranking metrics, then A/B tests on saves, skip rate, listening time and retention. If the ranker is down, serve the last computed list or editorial playlists.

## Playlists, library, sync and offline

Devices apply changes locally first, then reconcile with a versioned server copy.

### Library and playlist sync

- Every change appends to a per-user change log with an increasing sequence number.
- A device asks for changes since its last number and receives only the delta, including removals.
- Playlist edits are operations (add, remove, move), not whole-list overwrites.
- On a stale version the server returns 409. The client fetches the new state and replays its operations.
- Collaborative playlists push changes over WebSocket to members who are online.

### Multi-device control

- Each online device holds a WebSocket to the device sync service, with presence kept in Redis.
- One device is the active player. Others send commands (play, pause, seek, transfer) to it through the service.
- The active player publishes state on every change and periodically. Others interpolate the progress bar.
- Commands carry a sequence number so late or duplicate messages are ignored.
- At peak this is over 1.5 million open connections, so connection servers scale separately and route through pub/sub.

### Offline downloads

- Only entitled users download. The client stores encrypted segments and a persistent DRM license.
- Licenses expire, for example after 30 days, so the app must reconnect to renew them.
- Downloads are limited by device count per account.
- Plays made offline are queued on the device and uploaded later with their original timestamps.
- Tracks removed for rights reasons are marked unavailable at the next sync.

## Events, play counts, analytics and royalties

One event stream serves everyone, but money is calculated from a separate, audited batch path.

### Event envelope

```json
{ "eventId": "uuid", "type": "playback.progress", "userId": "u_1", "sessionId": "ps_789",
  "trackId": "trk_123", "msPlayed": 31000, "deviceId": "dev_9", "country": "IN",
  "offline": false, "clientTime": "...", "serverTime": "...", "schemaVersion": 3 }
```

### Consumers

| Consumer | Output | Latency |
| --- | --- | --- |
| History writer | Recently played | Seconds |
| Count aggregator (Flink) | Approximate public play counts, trending | About a minute |
| Feature pipeline | Features for ranking | Minutes |
| Data lake sink | Raw events in Parquet | Minutes |
| Fraud detector | Suspicious plays flagged | Minutes to hours |
| Royalty job | Payable streams per rights holder | Daily, closed monthly |

### Delivery rules

- Delivery is at least once, so consumers de-duplicate on `eventId`.
- Partition by `userId` to keep one listener's events in order.
- Schemas live in a registry and change only in backward-compatible ways.
- Events that fail repeatedly go to a dead-letter topic with an alert.

### Royalties and fraud

- A payable stream needs at least 30 seconds, a valid server-issued session and a plausible rate per account.
- Bot signals include looping one track for hours, many accounts on one device and impossible overlap between sessions.
- The monthly job reads immutable raw events, applies contract rules per country and plan, and writes a ledger.
- Closed months are never edited. Corrections are new adjustment entries.

## Caching, CDN, reliability and scaling

Popular tracks account for most plays, so layered caching absorbs most of the load before it reaches a database or origin.

### Cache layers

| Layer | Caches | Expiry |
| --- | --- | --- |
| Client | Segments, artwork, metadata, library | LRU by size; metadata by ETag |
| CDN edge | Segments and artwork | A year, since paths are immutable |
| CDN origin shield | Same | Protects object storage from misses |
| API edge | Public catalog and chart responses | Seconds to minutes |
| Redis | Track metadata, entitlements, rights, sessions | Minutes, invalidated by events |

Target a CDN hit rate above 95%. Prevent cache stampedes on new releases with request coalescing, jittered expiry and pre-warming.

### Failure handling

| Failure | Response |
| --- | --- |
| One CDN degrades | Player and grant service shift to the second CDN |
| Redis lost | Fall back to database with request limits; rebuild cache |
| Database primary fails | Automatic failover to a synchronous standby |
| Search or recommendations down | Hide or serve cached sections; playback unaffected |
| Kafka unavailable | Outbox and client queues hold events until recovery |
| Payment provider down | Keep current entitlements for a grace period |
| Whole region lost | Route to a second region and promote replicas |

### Scaling and disaster recovery

- Stateless services autoscale on request rate and latency, across three availability zones.
- Start in one region with a global CDN. Add read regions next, then multi-region writes only if required.
- Give each user a home region for writes; replicate the catalog everywhere.
- Targets: recovery point under 1 minute and recovery time under 15 minutes for the control plane.
- Keep point-in-time recovery for databases, cross-region copies of masters, and test restores quarterly.
- Shed load in order: recommendations, then social, then search. Protect playback and sign-in.

## Security, DRM, licensing, subscriptions and privacy

A commercial service cannot launch without music licences, and those contracts drive much of this design.

### Security

- Access tokens last about 15 minutes; refresh tokens rotate and are bound to a device.
- Passwords are hashed with Argon2id, or sign-in is delegated to Google and Apple.
- TLS everywhere, mutual TLS between services, encryption at rest, secrets in a managed vault.
- A web application firewall, bot detection and rate limits protect sign-in and search.
- Ownership checks on every playlist and library request. Admin tools need SSO, MFA and an audit log.
- Uploaded files are processed in isolated, sandboxed workers.

### Content protection

- Encrypt segments once with Common Encryption, then license them through Widevine, FairPlay and PlayReady. Check that each platform supports the chosen encryption mode.
- Use a managed multi-DRM provider rather than building license servers.
- Signed URLs stop link sharing. DRM stops simple file copying. Neither stops analog recording.

### Licensing

- Recordings (labels and distributors) and compositions (publishers and collecting societies) are licensed separately.
- Contracts set country availability, release times, free-tier limits and reporting formats.
- Takedowns must remove a track from search, playback and offline copies quickly.
- For a learning or portfolio build, use only your own, public-domain or suitably licensed Creative Commons audio.

### Subscriptions

| State | Entitled | Next |
| --- | --- | --- |
| Trial | Yes | Active or expired |
| Active | Yes | Past due or cancelled |
| Past due | Yes, for a grace period | Active or expired |
| Cancelled | Yes, until period end | Expired |
| Expired | Free tier only | Active on resubscribe |

Use Stripe or Razorpay on the web and the app stores' billing where their rules require it. Webhooks are verified, de-duplicated and reconciled daily. Card data never touches your servers.

### Privacy

- Plan for GDPR, India's DPDP Act and CCPA from the start: consent, export and deletion.
- Deletion removes personal data and anonymizes events kept for royalty records.
- Apply age checks and explicit-content controls, and keep private listening sessions out of social feeds.

## Observability, deployment and testing

Measure what the listener experiences, not only what the servers report.

### Service level indicators and alerts

| Indicator | Alert when (starting points) |
| --- | --- |
| Playback start success | Below 99.9% over 5 minutes |
| Time to first audio, p95 | Above 500 ms for 10 minutes |
| Rebuffer ratio | Above 0.5% for 10 minutes |
| API error rate and p95 latency | Error budget burning too fast |
| CDN hit rate | Below 95% |
| Event consumer lag | Above 5 minutes |
| Ingestion time per track | Above 15 minutes |

Use OpenTelemetry for traces, Prometheus and Grafana for metrics, structured logs with a shared request ID, and crash reporting on clients.

### Delivery

- Infrastructure as code with Terraform; containers on Kubernetes or ECS.
- CI runs lint, tests, security scans and builds on every pull request.
- Backend releases go out as canaries with automatic rollback. Mobile releases roll out in stages.
- Feature flags separate deploying from releasing.
- Schema changes follow expand, migrate, contract, so old and new code run together.
- Old API versions stay supported because old apps stay installed.

### Testing

| Kind | Focus |
| --- | --- |
| Unit and integration | Entitlements, rights rules, playlist merging, billing states |
| Contract | Service and client API compatibility |
| End to end | Sign up, search, play, save, subscribe |
| Device and network | Weak and switching networks, interruptions, offline |
| Load | 2× forecast peak, new-release spikes |
| Chaos | CDN, cache and database failures |

## Tech stack, roadmap, trade-offs and open questions

Build the smallest version that streams real audio end to end, then add one capability at a time.

### Suggested stack

| Layer | Start with | Move to at scale |
| --- | --- | --- |
| Web | Next.js, TypeScript, hls.js or Shaka Player | Same |
| Mobile | React Native with a native audio module | Native Swift and Kotlin players if needed |
| Backend | Node.js with NestJS, modular monolith | Extract services; Go for playback and device sync |
| Database | PostgreSQL | Sharding, plus ScyllaDB for history |
| Cache and queue | Redis, BullMQ | Redis cluster, Kafka, Flink |
| Search | PostgreSQL full text with trigram | OpenSearch |
| Media | FFmpeg workers, MinIO or S3 | Temporal-orchestrated transcoding fleet |
| Delivery | CloudFront or Cloudflare | Two or more CDNs |
| Recommendations | SQL co-occurrence, popularity | Two-tower retrieval and learned ranking |
| Infrastructure | Docker Compose | Terraform, Kubernetes or ECS |

### Build roadmap

| Phase | Deliver | Done when |
| --- | --- | --- |
| 0. Foundations | Repository, CI, auth, database schema | A user can sign up and sign in |
| 1. Catalog and playback | Upload, FFmpeg to HLS, signed URLs, web player | An uploaded track streams and seeks |
| 2. Library and playlists | Likes, playlists, queue, history | Changes persist across sessions |
| 3. Search | Autocomplete and filters | Misspelled queries still find tracks |
| 4. Events and discovery | Event pipeline, play counts, home feed, radio | Home changes with listening |
| 5. Multi-device and mobile | WebSocket control, mobile app, background audio | A phone controls the web player |
| 6. Offline and subscriptions | Downloads, plans, payments, entitlements | Premium works in payment test mode |
| 7. Production | Observability, load tests, CDN, DRM | Service level targets hold under load |

### Key trade-offs

| Decision | Gain | Cost |
| --- | --- | --- |
| Modular monolith first | Speed and simple operations | Later extraction work |
| Segmented HLS or DASH over whole files | Adaptive quality, fast start | Packaging complexity |
| AAC as the first codec | Plays everywhere | More bandwidth than Opus |
| Precomputed recommendations | Fast and cheap | Less responsive to the moment |
| Eventual consistency for counts and search | Scales easily | Brief staleness |
| Managed DRM and CDN | Less to build and run | Vendor cost and lock-in |

### Risks

- Licensing cost and negotiation time can exceed the engineering effort.
- CDN egress grows with every listening hour.
- Stream fraud takes royalty money from real artists.
- Background audio and downloads behave differently on each mobile platform; test early.

### Open questions

- [ ] Which platform comes first: web or mobile?
- [ ] Where will the audio come from, and which countries are served first?
- [ ] Are podcasts or music videos needed? Video changes storage, bandwidth and player design.
- [ ] What are the team size and monthly infrastructure budget?
