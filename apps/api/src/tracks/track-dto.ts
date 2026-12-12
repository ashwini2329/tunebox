import { Prisma } from '@prisma/client';
import type { PrismaService } from '../prisma.service';

export const trackInclude = {
  artists: { include: { artist: true }, orderBy: { position: 'asc' } },
} satisfies Prisma.TrackInclude;

export type TrackRow = Prisma.TrackGetPayload<{ include: typeof trackInclude }>;

export async function toDtos(prisma: PrismaService, userId: string, rows: TrackRow[]) {
  const likes = await prisma.libraryItem.findMany({
    where: { userId, itemType: 'TRACK', removedAt: null, itemId: { in: rows.map((t) => t.id) } },
    select: { itemId: true },
  });
  const liked = new Set(likes.map((l) => l.itemId));
  const stats = new Map(
    (await prisma.trackStats.findMany({ where: { trackId: { in: rows.map((t) => t.id) } } })).map((s) => [s.trackId, s.plays]),
  );
  return rows.map((track) => ({
    id: track.id,
    title: track.title,
    artist: track.artists.map((a) => a.artist.name).join(', '),
    durationMs: track.durationMs,
    license: track.license,
    status: track.status,
    failureReason: track.failureReason,
    mine: track.uploaderId === userId,
    liked: liked.has(track.id),
    plays: stats.get(track.id) ?? 0,
  }));
}

/** Published tracks in the order of the given IDs. Missing ones are left out. */
export async function publishedByIds(prisma: PrismaService, userId: string, ids: string[]) {
  const rows = await prisma.track.findMany({
    where: { id: { in: ids }, status: 'PUBLISHED' },
    include: trackInclude,
  });
  const byId = new Map((await toDtos(prisma, userId, rows)).map((t) => [t.id, t]));
  return ids.flatMap((id) => byId.get(id) ?? []);
}
