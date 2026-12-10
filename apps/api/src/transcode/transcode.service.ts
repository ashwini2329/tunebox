import { Injectable, Logger } from '@nestjs/common';
import { mkdir, mkdtemp, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PrismaService } from '../prisma.service';
import { StorageService } from '../storage/storage.service';
import { InvalidAudio, masterPlaylist, measureLoudness, probeDuration, sniffFormat, toHls } from './ffmpeg';
import { BITRATES, sourceKey, streamPrefix } from './keys';

const PLAYLIST_TYPE = 'application/vnd.apple.mpegurl';

@Injectable()
export class TranscodeService {
  private readonly logger = new Logger('Transcode');

  constructor(
    private readonly prisma: PrismaService,
    private readonly storage: StorageService,
  ) {}

  /** Safe to run again: output paths are fixed and rows are replaced together. */
  async process(trackId: string) {
    const track = await this.prisma.track.findUnique({ where: { id: trackId } });
    if (!track || track.status !== 'PROCESSING') return;

    const dir = await mkdtemp(join(tmpdir(), 'tunebox-'));
    try {
      const source = join(dir, 'source');
      await this.storage.download(sourceKey(trackId), source);
      const format = await sniffFormat(source);
      if (!format) throw new InvalidAudio('Unsupported file type');

      const seconds = await probeDuration(source, format);
      const loudnessLufs = await measureLoudness(source, format);
      const prefix = streamPrefix(trackId);

      for (const bitrate of BITRATES) {
        const out = join(dir, String(bitrate));
        await mkdir(out);
        await toHls(source, format, bitrate, out);
        for (const name of await readdir(out)) {
          const type = name.endsWith('.m3u8') ? PLAYLIST_TYPE : 'audio/mp4';
          await this.storage.putFile(`${prefix}${bitrate}/${name}`, join(out, name), type);
        }
      }
      const master = join(dir, 'master.m3u8');
      await writeFile(master, masterPlaylist(BITRATES));
      await this.storage.putFile(`${prefix}master.m3u8`, master, PLAYLIST_TYPE);

      await this.prisma.$transaction([
        this.prisma.trackAsset.deleteMany({ where: { trackId } }),
        this.prisma.trackAsset.createMany({
          data: BITRATES.map((bitrateKbps) => ({
            trackId,
            codec: 'aac',
            bitrateKbps,
            manifestKey: `${prefix}${bitrateKbps}/index.m3u8`,
          })),
        }),
        this.prisma.track.update({
          where: { id: trackId },
          data: { status: 'PUBLISHED', durationMs: Math.round(seconds * 1000), loudnessLufs },
        }),
        this.prisma.outboxEvent.create({
          data: { aggregateId: trackId, type: 'track.published', payload: { trackId } },
        }),
      ]);
      this.logger.log(`Published ${trackId}`);
    } catch (error) {
      // Deleted while we were working on it: remove whatever was already stored
      if (!(await this.prisma.track.findUnique({ where: { id: trackId } }))) {
        await this.storage.deletePrefix(streamPrefix(trackId));
        return;
      }
      if (!(error instanceof InvalidAudio)) throw error;
      await this.fail(trackId, error.message);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  }

  async fail(trackId: string, reason: string) {
    await this.prisma.track.updateMany({
      where: { id: trackId, status: 'PROCESSING' },
      data: { status: 'FAILED', failureReason: reason },
    });
  }
}
