import { Injectable, OnModuleDestroy } from '@nestjs/common';
import { Queue } from 'bullmq';
import { connection } from '../transcode/queue';
import type { DomainEvent } from './consumers';

export const EVENTS_QUEUE = 'events';

/** Where the outbox relay hands events over. Tests replace it. */
@Injectable()
export class EventQueue implements OnModuleDestroy {
  private queue?: Queue;

  async publish(id: string, event: DomainEvent) {
    this.queue ??= new Queue(EVENTS_QUEUE, { connection });
    await this.queue.add(event.type, event, {
      // The outbox row's ID, so that publishing it twice queues it once
      jobId: id,
      attempts: 5,
      backoff: { type: 'exponential', delay: 2000 },
      removeOnComplete: true,
      // Events that keep failing stay here for inspection: the dead-letter queue
      removeOnFail: 1000,
    });
  }

  async onModuleDestroy() {
    await this.queue?.close();
  }
}
