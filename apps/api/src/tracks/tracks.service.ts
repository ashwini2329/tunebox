import { Injectable, Logger } from '@nestjs/common';
import { ApiError } from '../common/errors';
import { env } from '../env';
import { PrismaService } from '../prisma.service';
import { StorageService } from '../storage/storage.service';
import { sniffFormat } from '../transcode/ffmpeg';
import { sourceKey, streamPrefix } from '../transcode/keys';
import { TranscodeQueue } from '../transcode/queue';
import { toDtos, trackInclude } from './track-dto';
import type { UploadInput } from './tracks.schemas';

const PAGE_SIZE = 50;
@Injectable()
export class TracksService {
  private readonly logger = new Logger('Tracks');

  constructor(
    private readonly prisma: PrismaService,
    private readonly storage: StorageService,
    private readonly queue: TranscodeQueue,
  ) {}

  async canUpload(userId: string) {
    if (env.UPLOADER_EMAILS.length === 0) return true;
    const user = await this.prisma.user.findUnique({ where: { id: userId } });
    return !!user && env.UPLOADER_EMAILS.includes(user.email);
  }

  /** Published tracks, plus the caller's own uploads in any state. Newest first. */
  async list(userId: string, cursor?: string) {
    const rows = await this.prisma.track.findMany({
      where: {
        OR: [{ status: 'PUBLISHED' }, { uploaderId: userId }],
        // IDs are time-ordered, so they work as a cursor
        ...(cursor ? { id: { lt: cursor } } : {}),
      },
      include: trackInclude,
      orderBy: { id: 'desc' },
      take: PAGE_SIZE + 1,
    });
    const page = rows.slice(0, PAGE_SIZE);
    return {
      tracks: await toDtos(this.prisma, userId, page),
      nextCursor: rows.length > PAGE_SIZE ? page[page.length - 1].id : null,
      canUpload: await this.canUpload(userId),
    };
  }

  async upload(userId: string, input: UploadInput, path: string) {
    if (!(await this.canUpload(userId))) {
      throw new ApiError(403, 'upload_not_allowed', 'Your account is not allowed to upload');
    }
    if (!(await sniffFormat(path))) {
      throw new ApiError(400, 'unsupported_file', 'Upload an MP3, M4A, AAC, WAV, FLAC or Ogg file');
    }

    const artist =
      (await this.prisma.artist.findFirst({ where: { name: { equals: input.artist, mode: 'insensitive' } } })) ??
      (await this.prisma.artist.create({ data: { name: input.artist } }));

    const track = await this.prisma.track.create({
      data: {
        uploaderId: userId,
        title: input.title,
        license: input.license,
        language: input.language,
        artists: { create: { artistId: artist.id } },
      },
      include: trackInclude,
    });

    try {
      await this.storage.putFile(sourceKey(track.id), path, 'application/octet-stream');
    } catch (error) {
      await this.prisma.track.delete({ where: { id: track.id } });
      throw error;
    }
    try {
      await this.queue.add(track.id);
    } catch (error) {
      // The upload is safe; the worker picks up pending tracks when it next starts
      this.logger.error(`Could not queue ${track.id}: ${(error as Error).message}`);
    }
    return (await toDtos(this.prisma, userId, [track]))[0];
  }

  async remove(userId: string, trackId: string) {
    const track = await this.prisma.track.findUnique({ where: { id: trackId } });
    // Same answer for "missing" and "not yours"
    if (!track || track.uploaderId !== userId) throw new ApiError(404, 'not_found', 'Track not found');

    await this.prisma.$transaction([
      this.prisma.playlistItem.deleteMany({ where: { trackId } }),
      this.prisma.libraryItem.deleteMany({ where: { itemType: 'TRACK', itemId: trackId } }),
      this.prisma.track.delete({ where: { id: trackId } }),
    ]);
    await this.storage.deletePrefix(streamPrefix(trackId));
    await this.storage.deletePrefix(`uploads/${trackId}/`);
  }
}
