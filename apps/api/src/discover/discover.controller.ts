import { Controller, Get, Query, Req, UseGuards } from '@nestjs/common';
import { z } from 'zod';
import { AuthedRequest, AuthGuard } from '../auth/auth.guard';
import { ZodPipe } from '../common/zod.pipe';
import { DiscoverService } from './discover.service';

const radioSchema = z.object({
  seed: z.uuid(),
  // Comma-separated IDs already queued, oldest first
  exclude: z
    .string()
    .optional()
    .transform((v) => (v ? v.split(',') : []))
    .pipe(z.array(z.uuid()).max(200)),
});

@Controller()
@UseGuards(AuthGuard)
export class DiscoverController {
  constructor(private readonly discover: DiscoverService) {}

  @Get('home')
  home(@Req() req: AuthedRequest) {
    return this.discover.home(req.userId);
  }

  @Get('radio')
  async radio(@Req() req: AuthedRequest, @Query(new ZodPipe(radioSchema)) query: z.infer<typeof radioSchema>) {
    return { tracks: await this.discover.radio(req.userId, query.seed, query.exclude) };
  }
}
