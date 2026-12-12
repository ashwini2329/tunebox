import { Body, Controller, HttpCode, Post, Req, UseGuards } from '@nestjs/common';
import { Throttle, ThrottlerGuard } from '@nestjs/throttler';
import { AuthedRequest, AuthGuard } from '../auth/auth.guard';
import { ZodPipe } from '../common/zod.pipe';
import { batchSchema } from './events.schemas';
import { EventsService } from './events.service';

@Controller('events')
@UseGuards(AuthGuard)
export class EventsController {
  constructor(private readonly events: EventsService) {}

  @Post('batch')
  @HttpCode(200)
  @UseGuards(ThrottlerGuard)
  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  batch(@Req() req: AuthedRequest, @Body(new ZodPipe(batchSchema)) body: { events: unknown[] }) {
    return this.events.ingest(req.userId, body.events);
  }
}
