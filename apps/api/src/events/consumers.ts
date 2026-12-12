import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma.service';
import type { PlaybackPayload } from './events.schemas';

export type DomainEvent = { type: string; payload: unknown };

/** The things that react to events. Each is safe to run twice on the same event. */
@Injectable()
export class EventConsumers {
  constructor(private readonly prisma: PrismaService) {}

  async handle(event: DomainEvent) {
    const payload = event.payload as PlaybackPayload;
    switch (event.type) {
      case 'playback.play':
        await this.once('history-writer', payload.eventId, (tx) =>
          tx.playHistory.create({
            data: { userId: payload.userId, trackId: payload.trackId, playedAt: new Date(payload.occurredAt) },
          }),
        );
        await this.once('count-aggregator', payload.eventId, (tx) => this.count(tx, payload.trackId, 'plays'));
        break;
      case 'playback.skip':
        await this.once('count-aggregator', payload.eventId, (tx) => this.count(tx, payload.trackId, 'skips'));
        break;
      // Other events, such as track.published, have no consumer yet
    }
  }

  private count(tx: Prisma.TransactionClient, trackId: string, field: 'plays' | 'skips') {
    return tx.trackStats.upsert({
      where: { trackId },
      create: { trackId, [field]: 1 },
      update: { [field]: { increment: 1 } },
    });
  }

  /** Runs the work and records the event as handled in one transaction, unless it was handled before. */
  private async once(consumer: string, eventId: string, work: (tx: Prisma.TransactionClient) => Promise<unknown>) {
    try {
      await this.prisma.$transaction(async (tx) => {
        const { count } = await tx.processedEvent.createMany({ data: { consumer, eventId }, skipDuplicates: true });
        if (count) await work(tx);
      });
    } catch (error) {
      // The track was deleted after the event was sent: nothing left to count
      if ((error as { code?: string }).code === 'P2003') return;
      throw error;
    }
  }
}
