import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { ApiError } from '../common/errors';
import { PrismaService } from '../prisma.service';
import { publishedByIds } from '../tracks/track-dto';
import type { EditInput } from './library.schemas';
import { keyBetween } from './position-key';

const MAX_PLAYLISTS = 200;
export const MAX_ITEMS = 500;

// "Missing" and "someone else's" get the same answer
const notFound = () => new ApiError(404, 'not_found', 'Playlist not found');

@Injectable()
export class PlaylistsService {
  constructor(private readonly prisma: PrismaService) {}

  async list(userId: string) {
    const rows = await this.prisma.playlist.findMany({
      where: { ownerId: userId },
      include: { _count: { select: { items: true } } },
      orderBy: { updatedAt: 'desc' },
    });
    return rows.map((p) => ({ id: p.id, title: p.title, version: p.version, trackCount: p._count.items }));
  }

  async get(userId: string, id: string) {
    const playlist = await this.prisma.playlist.findFirst({
      where: { id, ownerId: userId },
      include: { items: { orderBy: { positionKey: 'asc' } } },
    });
    if (!playlist) throw notFound();
    const tracks = await publishedByIds(this.prisma, userId, playlist.items.map((i) => i.trackId));
    const byId = new Map(tracks.map((t) => [t.id, t]));
    return {
      id: playlist.id,
      title: playlist.title,
      version: playlist.version,
      items: playlist.items.flatMap((i) => {
        const track = byId.get(i.trackId);
        return track ? [{ id: i.id, track }] : [];
      }),
    };
  }

  async create(userId: string, title: string) {
    if ((await this.prisma.playlist.count({ where: { ownerId: userId } })) >= MAX_PLAYLISTS) {
      throw new ApiError(400, 'limit_reached', `You can have at most ${MAX_PLAYLISTS} playlists`);
    }
    const p = await this.prisma.playlist.create({ data: { ownerId: userId, title } });
    return { id: p.id, title: p.title, version: p.version, trackCount: 0 };
  }

  async rename(userId: string, id: string, title: string) {
    const { count } = await this.prisma.playlist.updateMany({ where: { id, ownerId: userId }, data: { title } });
    if (!count) throw notFound();
  }

  async remove(userId: string, id: string) {
    const { count } = await this.prisma.playlist.deleteMany({ where: { id, ownerId: userId } });
    if (!count) throw notFound();
  }

  /** One add, remove or move, based on the version the client last saw. */
  async edit(userId: string, id: string, input: EditInput) {
    await this.prisma.$transaction(async (tx) => {
      // Bumping the version first locks the row, so two edits cannot interleave
      const { count } = await tx.playlist.updateMany({
        where: { id, ownerId: userId, version: input.version },
        data: { version: { increment: 1 } },
      });
      if (!count) {
        if (!(await tx.playlist.count({ where: { id, ownerId: userId } }))) throw notFound();
        throw new ApiError(409, 'version_conflict', 'This playlist changed somewhere else. Try again.');
      }
      await this.apply(tx, id, input);
    });
    return this.get(userId, id);
  }

  private async apply(tx: Prisma.TransactionClient, playlistId: string, input: EditInput) {
    const items = await tx.playlistItem.findMany({ where: { playlistId }, orderBy: { positionKey: 'asc' } });

    if (input.op === 'add') {
      if (items.length >= MAX_ITEMS) {
        throw new ApiError(400, 'limit_reached', `A playlist holds at most ${MAX_ITEMS} tracks`);
      }
      if (!(await tx.track.count({ where: { id: input.trackId, status: 'PUBLISHED' } }))) {
        throw new ApiError(404, 'not_found', 'This track is not available');
      }
      const positionKey = keyBetween(items.at(-1)?.positionKey ?? '', null);
      await tx.playlistItem.create({ data: { playlistId, trackId: input.trackId, positionKey } });
      return;
    }

    if (!items.some((i) => i.id === input.itemId)) {
      throw new ApiError(404, 'not_found', 'That track is no longer in the playlist');
    }
    if (input.op === 'remove') {
      await tx.playlistItem.delete({ where: { id: input.itemId } });
      return;
    }
    const others = items.filter((i) => i.id !== input.itemId);
    const index = Math.min(input.toIndex, others.length);
    const positionKey = keyBetween(others[index - 1]?.positionKey ?? '', others[index]?.positionKey ?? null);
    await tx.playlistItem.update({ where: { id: input.itemId }, data: { positionKey } });
  }
}
