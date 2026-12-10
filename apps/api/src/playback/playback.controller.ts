import { Body, Controller, Post, UseGuards } from '@nestjs/common';
import { z } from 'zod';
import { AuthGuard } from '../auth/auth.guard';
import { ApiError } from '../common/errors';
import { ZodPipe } from '../common/zod.pipe';
import { PrismaService } from '../prisma.service';
import { createMediaToken } from './media-token';

const sessionSchema = z.object({ trackId: z.uuid() });

@Controller('playback')
@UseGuards(AuthGuard)
export class PlaybackController {
  constructor(private readonly prisma: PrismaService) {}

  /** The one authorization round trip; the audio is then fetched with the signed URL. */
  @Post('sessions')
  async create(@Body(new ZodPipe(sessionSchema)) body: z.infer<typeof sessionSchema>) {
    const track = await this.prisma.track.findUnique({ where: { id: body.trackId } });
    if (!track || track.status !== 'PUBLISHED') {
      throw new ApiError(404, 'not_found', 'This track is not available');
    }
    const { token, expiresAt } = createMediaToken(track.id);
    return {
      manifestUrl: `/api/v1/media/${track.id}/${token}/master.m3u8`,
      durationMs: track.durationMs,
      expiresAt,
    };
  }
}
