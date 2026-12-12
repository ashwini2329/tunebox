import 'reflect-metadata';
import './env';
import { Logger, Module } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { Worker } from 'bullmq';
import { EventConsumers } from './events/consumers';
import { EVENTS_QUEUE } from './events/event-queue';
import { EventsModule } from './events/events.module';
import { OutboxRelay } from './events/outbox-relay';
import { PrismaModule, PrismaService } from './prisma.service';
import { StorageModule } from './storage/storage.service';
import { connection, TRANSCODE_QUEUE, TranscodeQueue } from './transcode/queue';
import { TranscodeService } from './transcode/transcode.service';

@Module({
  imports: [PrismaModule, StorageModule, EventsModule],
  providers: [TranscodeService, TranscodeQueue],
})
class WorkerModule {}

async function main() {
  const logger = new Logger('Worker');
  const app = await NestFactory.createApplicationContext(WorkerModule);
  const transcode = app.get(TranscodeService);

  const worker = new Worker<{ trackId: string }>(
    TRANSCODE_QUEUE,
    (job) => transcode.process(job.data.trackId),
    { connection, concurrency: 2 },
  );
  worker.on('failed', (job, error) => {
    logger.error(`Job ${job?.id} failed: ${error.message}`);
    if (job && job.attemptsMade >= (job.opts.attempts ?? 1)) {
      void transcode.fail(job.data.trackId, 'Processing failed. Delete the track and upload it again.');
    }
  });

  // Events: the outbox relay feeds the queue, and the queue feeds the consumers
  const consumers = app.get(EventConsumers);
  const events = new Worker(EVENTS_QUEUE, (job) => consumers.handle({ type: job.name, payload: job.data.payload }), {
    connection,
    concurrency: 4,
  });
  events.on('failed', (job, error) => logger.error(`Event ${job?.id} failed: ${error.message}`));
  const relay = app.get(OutboxRelay);
  let relaying = false;
  const relayTimer = setInterval(() => {
    if (relaying) return;
    relaying = true;
    relay
      .relayOnce()
      .catch((error: Error) => logger.error(`Outbox relay failed: ${error.message}`))
      .finally(() => (relaying = false));
  }, 1000);

  // Re-queue anything uploaded while the queue was unreachable
  const pending = await app.get(PrismaService).track.findMany({ where: { status: 'PROCESSING' }, select: { id: true } });
  for (const { id } of pending) await app.get(TranscodeQueue).add(id);
  logger.log(`Waiting for uploads (${pending.length} pending)`);

  const stop = async () => {
    clearInterval(relayTimer);
    await Promise.all([worker.close(), events.close()]);
    await app.close();
    process.exit(0);
  };
  process.once('SIGINT', stop);
  process.once('SIGTERM', stop);
}

void main();
