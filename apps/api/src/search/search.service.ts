import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { ApiError } from '../common/errors';
import { PrismaService } from '../prisma.service';
import { publishedByIds, toDtos, trackInclude } from '../tracks/track-dto';
import type { SearchInput } from './search.schemas';

const MIN_LENGTH = 2;
// How close a misspelled word must be, from 0 to 1. Lower finds more but adds noise.
const TYPO_THRESHOLD = 0.4;

const escape = (text: string) => text.replace(/[\\%_]/g, '\\$&');

/**
 * "Contains" patterns for the query with two neighbouring letters swapped ("rian" for "rain").
 * Trigrams barely overlap on short words, so this very common slip needs its own rule.
 */
function swapped(raw: string): string[] {
  if (raw.length > 30) return [];
  const variants = new Set<string>();
  for (let i = 0; i < raw.length - 1; i++) {
    if (raw[i] === raw[i + 1] || raw[i] === ' ' || raw[i + 1] === ' ') continue;
    variants.add(`%${escape(raw.slice(0, i) + raw[i + 1] + raw[i] + raw.slice(i + 2))}%`);
  }
  return [...variants];
}

/** What to match against: the text itself, and patterns for "starts with" and "contains". */
function terms(raw: string) {
  const escaped = escape(raw);
  return { q: raw, prefix: `${escaped}%`, contains: `%${escaped}%`, swaps: swapped(raw) };
}
type Terms = ReturnType<typeof terms>;

/** Misspelled queries match through trigrams; exact text, prefixes and substrings rank above them. */
const matches = (t: Terms, column: Prisma.Sql) =>
  Prisma.sql`(${t.q}::text <% ${column} OR ${column} ILIKE ${t.contains} OR ${column} ILIKE ANY(${t.swaps}::text[]))`;

const score = (t: Terms, column: Prisma.Sql) => Prisma.sql`(
  word_similarity(${t.q}::text, ${column})
  + CASE WHEN ${column} ILIKE ${t.prefix} THEN 0.4 WHEN ${column} ILIKE ${t.contains} THEN 0.2
       WHEN ${column} ILIKE ANY(${t.swaps}::text[]) THEN 0.15 ELSE 0 END
)`;

@Injectable()
export class SearchService {
  constructor(private readonly prisma: PrismaService) {}

  /** Runs queries with a looser typo threshold. The setting lasts only for this transaction. */
  private async fuzzy<T>(query: Prisma.Sql): Promise<T[]> {
    const [, rows] = await this.prisma.$transaction([
      this.prisma.$executeRawUnsafe(`SET LOCAL pg_trgm.word_similarity_threshold = ${TYPO_THRESHOLD}`),
      this.prisma.$queryRaw<T[]>(query),
    ]);
    return rows;
  }

  async search(userId: string, { q, types }: SearchInput) {
    const result = { tracks: [] as unknown[], artists: [] as unknown[], playlists: [] as unknown[] };
    if (q.length < MIN_LENGTH) return result;
    const t = terms(q);

    const [tracks, artists, playlists] = await Promise.all([
      types.includes('tracks') ? this.tracks(userId, t) : [],
      types.includes('artists') ? this.artists(t) : [],
      types.includes('playlists') ? this.playlists(userId, t) : [],
    ]);
    return { tracks, artists, playlists };
  }

  private async tracks(userId: string, t: Terms) {
    const rows = await this.fuzzy<{ id: string }>(Prisma.sql`
      SELECT t.id,
        MAX(GREATEST(${score(t, Prisma.sql`t.title`)}, COALESCE(${score(t, Prisma.sql`a.name`)}, 0))) AS score
      FROM tracks t
      LEFT JOIN track_artists ta ON ta.track_id = t.id
      LEFT JOIN artists a ON a.id = ta.artist_id
      WHERE t.status = 'PUBLISHED'
        AND (${matches(t, Prisma.sql`t.title`)} OR ${matches(t, Prisma.sql`a.name`)})
      GROUP BY t.id
      ORDER BY score DESC, t.id DESC
      LIMIT 20`);
    return publishedByIds(this.prisma, userId, rows.map((r) => r.id));
  }

  private artists(t: Terms) {
    return this.fuzzy<{ id: string; name: string; trackCount: number }>(Prisma.sql`
      SELECT a.id, a.name, COUNT(DISTINCT t.id)::int AS "trackCount"
      FROM artists a
      JOIN track_artists ta ON ta.artist_id = a.id
      JOIN tracks t ON t.id = ta.track_id AND t.status = 'PUBLISHED'
      WHERE ${matches(t, Prisma.sql`a.name`)}
      GROUP BY a.id
      ORDER BY MAX(${score(t, Prisma.sql`a.name`)}) DESC, a.name
      LIMIT 8`);
  }

  /** Only the searcher's own playlists, since playlists are private. */
  private playlists(userId: string, t: Terms) {
    return this.fuzzy<{ id: string; title: string; trackCount: number }>(Prisma.sql`
      SELECT p.id, p.title,
        (SELECT COUNT(*) FROM playlist_items i WHERE i.playlist_id = p.id)::int AS "trackCount"
      FROM playlists p
      WHERE p.owner_id = ${userId}::uuid AND ${matches(t, Prisma.sql`p.title`)}
      ORDER BY ${score(t, Prisma.sql`p.title`)} DESC, p.title
      LIMIT 8`);
  }

  /** Completions for the search box: track titles and artist names, best first. */
  async suggest(q: string) {
    if (q.length < MIN_LENGTH) return [];
    const t = terms(q);
    const rows = await this.fuzzy<{ label: string }>(Prisma.sql`
      SELECT label FROM (
        SELECT t.title AS label, ${score(t, Prisma.sql`t.title`)} AS score
        FROM tracks t WHERE t.status = 'PUBLISHED' AND ${matches(t, Prisma.sql`t.title`)}
        UNION ALL
        SELECT a.name AS label, ${score(t, Prisma.sql`a.name`)} AS score
        FROM artists a
        WHERE ${matches(t, Prisma.sql`a.name`)}
          AND EXISTS (
            SELECT 1 FROM track_artists ta JOIN tracks t ON t.id = ta.track_id
            WHERE ta.artist_id = a.id AND t.status = 'PUBLISHED')
      ) s
      GROUP BY label
      ORDER BY MAX(score) DESC, label
      LIMIT 6`);
    return rows.map((r) => r.label);
  }

  async artist(userId: string, id: string) {
    const artist = await this.prisma.artist.findUnique({ where: { id } });
    if (!artist) throw new ApiError(404, 'not_found', 'Artist not found');
    const rows = await this.prisma.track.findMany({
      where: { status: 'PUBLISHED', artists: { some: { artistId: id } } },
      include: trackInclude,
      orderBy: { id: 'desc' },
      take: 100,
    });
    return { artist: { id: artist.id, name: artist.name }, tracks: await toDtos(this.prisma, userId, rows) };
  }
}
