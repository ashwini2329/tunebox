import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma.service';
import { EventQueue } from './event-queue';

/** Moves events from the outbox table to the queue. A crash in between only means a repeat, which is harmless. */
@Injectable()
export class OutboxRelay {
  constructor(
    private readonly prisma: PrismaService,
    private readonly queue: EventQueue,
  ) {}

  /** Returns how many events it handed over. */
  async relayOnce(batch = 100): Promise<number> {
    const rows = await this.prisma.outboxEvent.findMany({
      where: { publishedAt: null },
      orderBy: { id: 'asc' },
      take: batch,
    });
    for (const row of rows) {
      await this.queue.publish(row.id, { type: row.type, payload: row.payload });
      await this.prisma.outboxEvent.update({ where: { id: row.id }, data: { publishedAt: new Date() } });
    }
    return rows.length;
  }
}
