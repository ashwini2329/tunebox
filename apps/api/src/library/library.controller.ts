import { Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Put, Req, UseGuards } from '@nestjs/common';
import { AuthedRequest, AuthGuard } from '../auth/auth.guard';
import { ZodPipe } from '../common/zod.pipe';
import { QueueInput, queueSchema } from './library.schemas';
import { LibraryService } from './library.service';

@Controller('me')
@UseGuards(AuthGuard)
export class LibraryController {
  constructor(private readonly library: LibraryService) {}

  @Get('library/tracks')
  async liked(@Req() req: AuthedRequest) {
    return { tracks: await this.library.liked(req.userId) };
  }

  @Put('library/tracks/:id')
  @HttpCode(204)
  async like(@Req() req: AuthedRequest, @Param('id', ParseUUIDPipe) id: string) {
    await this.library.like(req.userId, id);
  }

  @Delete('library/tracks/:id')
  @HttpCode(204)
  async unlike(@Req() req: AuthedRequest, @Param('id', ParseUUIDPipe) id: string) {
    await this.library.unlike(req.userId, id);
  }

  @Get('history')
  async history(@Req() req: AuthedRequest) {
    return { tracks: await this.library.recent(req.userId) };
  }

  @Get('queue')
  queue(@Req() req: AuthedRequest) {
    return this.library.queue(req.userId);
  }

  @Put('queue')
  @HttpCode(204)
  async saveQueue(@Req() req: AuthedRequest, @Body(new ZodPipe(queueSchema)) body: QueueInput) {
    await this.library.saveQueue(req.userId, body);
  }
}
