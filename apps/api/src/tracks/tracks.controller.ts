import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  Req,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { Throttle, ThrottlerGuard } from '@nestjs/throttler';
import { rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { diskStorage } from 'multer';
import { AuthedRequest, AuthGuard } from '../auth/auth.guard';
import { ApiError } from '../common/errors';
import { ZodPipe } from '../common/zod.pipe';
import { ListInput, listSchema, uploadSchema } from './tracks.schemas';
import { TracksService } from './tracks.service';

export const MAX_UPLOAD_BYTES = 100 * 1024 * 1024;

@Controller('tracks')
@UseGuards(AuthGuard)
export class TracksController {
  constructor(private readonly tracks: TracksService) {}

  @Get()
  list(@Req() req: AuthedRequest, @Query(new ZodPipe(listSchema)) query: ListInput) {
    return this.tracks.list(req.userId, query.cursor);
  }

  @Post()
  @UseGuards(ThrottlerGuard)
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  @UseInterceptors(
    FileInterceptor('file', {
      storage: diskStorage({ destination: tmpdir() }),
      limits: { fileSize: MAX_UPLOAD_BYTES, files: 1, fields: 5 },
    }),
  )
  async upload(
    @Req() req: AuthedRequest,
    @Body() body: unknown,
    @UploadedFile() file: Express.Multer.File | undefined,
  ) {
    if (!file) throw new ApiError(400, 'validation_failed', 'Choose an audio file');
    try {
      const input = new ZodPipe(uploadSchema).transform(body);
      return { track: await this.tracks.upload(req.userId, input, file.path) };
    } finally {
      await rm(file.path, { force: true });
    }
  }

  @Delete(':id')
  @HttpCode(204)
  async remove(@Req() req: AuthedRequest, @Param('id', ParseUUIDPipe) id: string) {
    await this.tracks.remove(req.userId, id);
  }
}
