import { Injectable } from '@nestjs/common';
import { ApiError } from '../common/errors';
import { PrismaService } from '../prisma.service';
import { publishedByIds } from '../tracks/track-dto';
import type { QueueInput } from './library.schemas';

/** Likes, listening history and the saved queue: everything under /me. */
@Injectable()
export class LibraryService {
  constructor(private readonly prisma: PrismaService) {}

  private async requirePublished(trackId: string) {
    const found = await this.prisma.track.count({ where: { id: trackId, status: 'PUBLISHED' } });
    if (!found) throw new ApiError(404, 'not_found', 'This track is not available');
  }

  async liked(userId: string) {
    const items = await this.prisma.libraryItem.findMany({
      where: { userId, itemType: 'TRACK', removedAt: null },
      orderBy: { addedAt: 'desc' },
      take: 500,
    });
    return publishedByIds(this.prisma, userId, items.map((i) => i.itemId));
  }

  async like(userId: string, trackId: string) {
    await this.requirePublished(trackId);
    const key = { userId, itemType: 'TRACK' as const, itemId: trackId };
    const existing = await this.prisma.libraryItem.findUnique({ where: { userId_itemType_itemId: key } });
    // Liking twice keeps the original date, so the list does not reorder
    if (existing && !existing.removedAt) return;
    await this.prisma.libraryItem.upsert({
      where: { userId_itemType_itemId: key },
      create: key,
      update: { addedAt: new Date(), removedAt: null },
    });
  }

  /** Kept as a dated removal, so that other devices can sync it later. */
  async unlike(userId: string, trackId: string) {
    await this.prisma.libraryItem.updateMany({
      where: { userId, itemType: 'TRACK', itemId: trackId, removedAt: null },
      data: { removedAt: new Date() },
    });
  }

  /** Each track once, most recently played first. */
  async recent(userId: string) {
    const rows = await this.prisma.playHistory.groupBy({
      by: ['trackId'],
      where: { userId },
      _max: { playedAt: true },
      orderBy: { _max: { playedAt: 'desc' } },
      take: 50,
    });
    return publishedByIds(this.prisma, userId, rows.map((r) => r.trackId));
  }

  async recordPlay(userId: string, trackId: string) {
    await this.requirePublished(trackId);
    await this.prisma.playHistory.create({ data: { userId, trackId } });
  }

  async queue(userId: string) {
    const saved = await this.prisma.playbackQueue.findUnique({ where: { userId } });
    if (!saved) return { tracks: [], currentIndex: 0 };
    const tracks = await publishedByIds(this.prisma, userId, saved.trackIds);
    // Deleted tracks drop out; keep pointing at the same one, or the next that survives
    const alive = new Set(tracks.map((t) => t.id));
    const before = saved.trackIds.slice(0, saved.currentIndex).filter((id) => alive.has(id)).length;
    return { tracks, currentIndex: Math.min(before, Math.max(tracks.length - 1, 0)) };
  }

  async saveQueue(userId: string, { trackIds, currentIndex }: QueueInput) {
    const data = { trackIds, currentIndex: Math.min(currentIndex, Math.max(trackIds.length - 1, 0)) };
    await this.prisma.playbackQueue.upsert({
      where: { userId },
      create: { userId, ...data },
      update: data,
    });
  }
}
