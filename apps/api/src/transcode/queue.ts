import { Injectable, OnModuleDestroy } from '@nestjs/common';
import { Queue } from 'bullmq';
import { env } from '../env';

export const TRANSCODE_QUEUE = 'transcode';
export const connection = { url: env.REDIS_URL };

@Injectable()
export class TranscodeQueue implements OnModuleDestroy {
  private queue?: Queue;

  async add(trackId: string) {
    this.queue ??= new Queue(TRANSCODE_QUEUE, { connection });
    await this.queue.add(
      'transcode',
      { trackId },
      {
        // One job per track: adding it twice does nothing
        jobId: trackId,
        attempts: 3,
        backoff: { type: 'exponential', delay: 5000 },
        removeOnComplete: true,
        removeOnFail: true,
      },
    );
  }

  async onModuleDestroy() {
    await this.queue?.close();
  }
}
