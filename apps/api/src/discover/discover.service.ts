import { Injectable } from '@nestjs/common';
import { ApiError } from '../common/errors';
import { LibraryService } from '../library/library.service';
import { PrismaService } from '../prisma.service';
import { publishedByIds, toDtos, trackInclude } from '../tracks/track-dto';

const DAY = 24 * 60 * 60 * 1000;
const SECTION_SIZE = 10;

type Scores = Map<string, number>;
const add = (scores: Scores, id: string, value: number) => scores.set(id, (scores.get(id) ?? 0) + value);

/** Highest scores first, with at most `perArtist` tracks from one artist so the list is not one band. */
function pick(scores: Scores, artistOf: Map<string, string>, limit: number, perArtist: number, skip = new Set<string>()) {
  const taken = new Map<string, number>();
  const ids: string[] = [];
  for (const [id] of [...scores].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? 1 : -1))) {
    if (skip.has(id)) continue;
    const artist = artistOf.get(id) ?? id;
    if ((taken.get(artist) ?? 0) >= perArtist) continue;
    taken.set(artist, (taken.get(artist) ?? 0) + 1);
    ids.push(id);
    if (ids.length === limit) break;
  }
  return ids;
}

@Injectable()
export class DiscoverService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly library: LibraryService,
  ) {}

  /** What the listener has played, skipped and saved, boiled down to weights. */
  private async taste(userId: string) {
    const [plays, skips, likes, lastDay] = await Promise.all([
      this.prisma.playbackEvent.groupBy({
        by: ['trackId'],
        where: { userId, type: 'play', occurredAt: { gte: new Date(Date.now() - 30 * DAY) } },
        _count: { _all: true },
      }),
      this.prisma.playbackEvent.groupBy({
        by: ['trackId'],
        where: { userId, type: 'skip', occurredAt: { gte: new Date(Date.now() - 14 * DAY) } },
        _count: { _all: true },
      }),
      this.prisma.libraryItem.findMany({
        where: { userId, itemType: 'TRACK', removedAt: null },
        select: { itemId: true },
      }),
      this.prisma.playbackEvent.findMany({
        where: { userId, type: 'play', occurredAt: { gte: new Date(Date.now() - DAY) } },
        select: { trackId: true },
        distinct: ['trackId'],
      }),
    ]);
    const played = new Map(plays.map((p) => [p.trackId, p._count._all]));
    const skipped = new Map(skips.map((s) => [s.trackId, s._count._all]));
    const liked = new Set(likes.map((l) => l.itemId));
    const seeds = [...new Set([...played.keys(), ...liked])];

    // An artist matters in proportion to how much their tracks were played, and more if they were saved
    const artistWeight = new Map<string, number>();
    if (seeds.length) {
      for (const link of await this.prisma.trackArtist.findMany({ where: { trackId: { in: seeds } } })) {
        const weight = (played.get(link.trackId) ?? 0) + (liked.has(link.trackId) ? 3 : 0);
        artistWeight.set(link.artistId, (artistWeight.get(link.artistId) ?? 0) + weight);
      }
    }
    return { played, skipped, liked, seeds, artistWeight, heardToday: new Set(lastDay.map((e) => e.trackId)) };
  }

  /** Tracks that share a playlist with any of the given tracks, with how many playlists they share. */
  private async alongside(trackIds: string[]) {
    if (!trackIds.length) return [];
    return this.prisma.$queryRaw<{ trackId: string; n: number }[]>`
      SELECT b.track_id AS "trackId", COUNT(DISTINCT a.playlist_id)::int AS n
      FROM playlist_items a
      JOIN playlist_items b ON b.playlist_id = a.playlist_id AND b.track_id <> a.track_id
      WHERE a.track_id = ANY(${trackIds}::uuid[])
      GROUP BY b.track_id`;
  }

  private async trending(limit: number) {
    const rows = await this.prisma.playbackEvent.groupBy({
      by: ['trackId'],
      where: { type: 'play', occurredAt: { gte: new Date(Date.now() - 7 * DAY) }, track: { status: 'PUBLISHED' } },
      _count: { _all: true },
      orderBy: [{ _count: { trackId: 'desc' } }, { trackId: 'desc' }],
      take: limit,
    });
    return rows.map((r) => ({ trackId: r.trackId, plays: r._count._all }));
  }

  /** Each track's main artist and age, for tracks that could be recommended. */
  private async describe(ids: string[]) {
    const rows = await this.prisma.track.findMany({
      where: { id: { in: ids }, status: 'PUBLISHED' },
      select: { id: true, createdAt: true, artists: { select: { artistId: true }, orderBy: { position: 'asc' } } },
    });
    return new Map(rows.map((r) => [r.id, { artist: r.artists[0]?.artistId, createdAt: r.createdAt, artists: r.artists.map((a) => a.artistId) }]));
  }

  /** "Made for you": candidates from favourite artists, shared playlists and what is popular, then ranked. */
  async recommend(userId: string, limit = SECTION_SIZE) {
    const taste = await this.taste(userId);
    if (!taste.seeds.length) return [];

    const scores: Scores = new Map();
    const topArtists = [...taste.artistWeight].sort((a, b) => b[1] - a[1]).slice(0, 10);
    const byArtist = await this.prisma.trackArtist.findMany({
      where: { artistId: { in: topArtists.map(([id]) => id) }, track: { status: 'PUBLISHED' } },
      select: { trackId: true, artistId: true },
      take: 300,
    });
    const weight = new Map(topArtists);
    for (const link of byArtist) add(scores, link.trackId, Math.log1p(weight.get(link.artistId) ?? 0) * 2);
    for (const { trackId, n } of await this.alongside(taste.seeds)) add(scores, trackId, 2 * n);
    for (const { trackId, plays } of await this.trending(30)) add(scores, trackId, Math.log1p(plays) * 0.5);

    const info = await this.describe([...scores.keys()]);
    for (const [id, score] of scores) {
      const about = info.get(id);
      if (!about) {
        scores.delete(id);
        continue;
      }
      const fresh = Date.now() - about.createdAt.getTime() < 7 * DAY ? 0.5 : 0;
      // Already saved or played a lot: it is not a discovery
      const familiar = (taste.liked.has(id) ? 1 : 0) + 0.3 * (taste.played.get(id) ?? 0);
      scores.set(id, score + fresh - familiar - 2 * (taste.skipped.get(id) ?? 0));
    }
    for (const id of taste.heardToday) scores.delete(id);
    for (const [id, score] of scores) if (score <= 0) scores.delete(id);

    const artistOf = new Map([...info].flatMap(([id, i]) => (i.artist ? [[id, i.artist] as const] : [])));
    return publishedByIds(this.prisma, userId, pick(scores, artistOf, limit, 2));
  }

  /** Published tracks in one language, most played first and then newest. */
  private async inLanguage(userId: string, language: string) {
    const rows = await this.prisma.track.findMany({
      where: { status: 'PUBLISHED', language },
      include: { ...trackInclude, stats: true },
      orderBy: { id: 'desc' },
      take: 50,
    });
    rows.sort((a, b) => (b.stats?.plays ?? 0) - (a.stats?.plays ?? 0));
    return toDtos(this.prisma, userId, rows.slice(0, SECTION_SIZE));
  }

  async home(userId: string) {
    const [jump, forYou, trending, fresh, hindi] = await Promise.all([
      this.library.recent(userId).then((tracks) => tracks.slice(0, 8)),
      this.recommend(userId),
      this.trending(SECTION_SIZE).then((rows) => publishedByIds(this.prisma, userId, rows.map((r) => r.trackId))),
      this.prisma.track
        .findMany({ where: { status: 'PUBLISHED' }, include: trackInclude, orderBy: { id: 'desc' }, take: SECTION_SIZE })
        .then((rows) => toDtos(this.prisma, userId, rows)),
      this.inLanguage(userId, 'hi'),
    ]);
    const sections = [
      { id: 'jump-back', title: 'Jump back in', tracks: jump },
      { id: 'for-you', title: 'Made for you', tracks: forYou },
      { id: 'trending', title: 'Trending this week', tracks: trending },
      { id: 'new', title: 'New uploads', tracks: fresh },
      { id: 'hindi', title: 'Hindi & Bollywood', tracks: hindi },
    ];
    return { sections: sections.filter((s) => s.tracks.length) };
  }

  /**
   * An endless queue from one track. Skipped tracks drop in rank (the listener's skips are already
   * recorded as events), and anything in `exclude` is not repeated until the catalog is used up.
   */
  async radio(userId: string, seedId: string, exclude: string[], limit = SECTION_SIZE) {
    const seed = await this.prisma.track.findFirst({
      where: { id: seedId, status: 'PUBLISHED' },
      include: { artists: true },
    });
    if (!seed) throw new ApiError(404, 'not_found', 'This track is not available');

    const taste = await this.taste(userId);
    const seedArtists = new Set(seed.artists.map((a) => a.artistId));
    const scores: Scores = new Map();

    const sameArtist = await this.prisma.trackArtist.findMany({
      where: { artistId: { in: [...seedArtists] }, track: { status: 'PUBLISHED' } },
      select: { trackId: true },
      take: 100,
    });
    for (const { trackId } of sameArtist) add(scores, trackId, 3);
    for (const { trackId, n } of await this.alongside([seedId])) add(scores, trackId, 2 * n);
    for (const { trackId, plays } of await this.trending(30)) add(scores, trackId, Math.log1p(plays) * 0.3);
    // A few random tracks, so that the radio can wander beyond what is obviously similar
    const wildcards = await this.prisma.$queryRaw<{ id: string }[]>`
      SELECT id FROM tracks WHERE status = 'PUBLISHED' ORDER BY random() LIMIT 30`;
    for (const { id } of wildcards) add(scores, id, 0);

    const info = await this.describe([...scores.keys()]);
    for (const [id, score] of scores) {
      const about = info.get(id);
      if (!about) {
        scores.delete(id);
        continue;
      }
      const taken = about.artists.reduce((sum, a) => sum + Math.log1p(taste.artistWeight.get(a) ?? 0), 0) * 0.5;
      const skips = taste.skipped.get(id) ?? 0;
      scores.set(id, score + taken + (taste.liked.has(id) ? 1 : 0) - 2 * skips + Math.random() * 0.8);
    }
    scores.delete(seedId);

    const artistOf = new Map([...info].flatMap(([id, i]) => (i.artist ? [[id, i.artist] as const] : [])));
    const avoid = new Set(exclude);
    let ids = pick(scores, artistOf, limit, 3, avoid);
    if (ids.length < limit) {
      // The catalog is small or used up: start repeating, but not the last few tracks
      const recent = new Set(exclude.slice(-3));
      recent.add(seedId);
      const more = pick(scores, artistOf, limit - ids.length, 3, new Set([...recent, ...ids]));
      ids = [...ids, ...more];
    }
    return publishedByIds(this.prisma, userId, ids);
  }
}

