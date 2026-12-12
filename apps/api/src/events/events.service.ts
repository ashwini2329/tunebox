import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma.service';
import { eventSchema, PlaybackEventInput, PlaybackPayload } from './events.schemas';

const MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;
// A play counts after 30 seconds, or half of a track shorter than a minute
export const countedAfterMs = (durationMs: number) => Math.min(30_000, durationMs / 2);

@Injectable()
export class EventsService {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * Stores the events and queues them for the consumers, in one transaction.
   * Events seen before are skipped, and invalid ones are ignored rather than failing the batch.
   */
  async ingest(userId: string, raw: unknown[]) {
    const parsed = raw.flatMap((item) => {
      const result = eventSchema.safeParse(item);
      return result.success ? [result.data] : [];
    });
    const tracks = new Map(
      (
        await this.prisma.track.findMany({
          where: { id: { in: parsed.map((e) => e.trackId) }, status: 'PUBLISHED' },
          select: { id: true, durationMs: true },
        })
      ).map((t) => [t.id, t.durationMs]),
    );

    const now = Date.now();
    const valid = parsed.filter((e) => this.plausible(e, tracks.get(e.trackId)));
    const known = new Set(
      (await this.prisma.playbackEvent.findMany({ where: { id: { in: valid.map((e) => e.eventId) } }, select: { id: true } })).map(
        (e) => e.id,
      ),
    );
    const fresh = valid.filter((e) => !known.has(e.eventId));
    // Clients can be wrong about the time, so it is kept within the last week and never in the future
    const rows = fresh.map((e) => ({
      ...e,
      occurredAt: new Date(Math.min(now, Math.max(now - MAX_AGE_MS, e.clientTime ? Date.parse(e.clientTime) : now))),
    }));

    if (rows.length) {
      await this.prisma.$transaction([
        this.prisma.playbackEvent.createMany({
          data: rows.map((e) => ({
            id: e.eventId,
            userId,
            trackId: e.trackId,
            type: e.type,
            msPlayed: e.msPlayed,
            occurredAt: e.occurredAt,
          })),
          skipDuplicates: true,
        }),
        this.prisma.outboxEvent.createMany({
          data: rows.map((e) => ({
            aggregateId: e.eventId,
            type: `playback.${e.type}`,
            payload: {
              eventId: e.eventId,
              userId,
              trackId: e.trackId,
              msPlayed: e.msPlayed,
              occurredAt: e.occurredAt.toISOString(),
            } satisfies PlaybackPayload,
          })),
        }),
      ]);
    }
    return { accepted: rows.length, ignored: raw.length - rows.length };
  }

  private plausible(event: PlaybackEventInput, durationMs: number | undefined) {
    if (durationMs === undefined) return false;
    // Nobody hears more of a track than its length (plus a little slack for rounding)
    if (event.msPlayed > durationMs + 5_000) return false;
    // A play that did not last long enough to count is not a play
    if (event.type === 'play' && event.msPlayed < countedAfterMs(durationMs) - 1_000) return false;
    return true;
  }
}
