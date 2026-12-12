import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { EventConsumers } from './consumers';
import { EventQueue } from './event-queue';
import { EventsController } from './events.controller';
import { EventsService } from './events.service';
import { OutboxRelay } from './outbox-relay';

@Module({
  imports: [AuthModule],
  controllers: [EventsController],
  providers: [EventsService, EventConsumers, EventQueue, OutboxRelay],
  exports: [EventConsumers, EventQueue, OutboxRelay],
})
export class EventsModule {}
