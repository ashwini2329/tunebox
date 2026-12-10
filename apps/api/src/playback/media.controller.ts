import { Controller, Get, Param, Res } from '@nestjs/common';
import type { Response } from 'express';
import { pipeline } from 'node:stream/promises';
import { ApiError } from '../common/errors';
import { StorageService } from '../storage/storage.service';
import { streamPrefix } from '../transcode/keys';
import { verifyMediaToken } from './media-token';

const ALLOWED = /^(master\.m3u8|(48|96|160|320)\/(index\.m3u8|init\.mp4|seg_\d{3,}\.m4s))$/;

/**
 * Stands in for the CDN edge: it trusts the signature in the path and never
 * touches the database. The token is a path segment so that the relative URLs
 * inside the playlists carry it automatically.
 */
@Controller('media')
export class MediaController {
  constructor(private readonly storage: StorageService) {}

  @Get(':trackId/:token/*path')
  async serve(
    @Param('trackId') trackId: string,
    @Param('token') token: string,
    @Param('path') path: string | string[],
    @Res() res: Response,
  ) {
    if (!verifyMediaToken(trackId, token)) {
      throw new ApiError(403, 'link_expired', 'This playback link is not valid');
    }
    const file = Array.isArray(path) ? path.join('/') : path;
    const object = ALLOWED.test(file) ? await this.storage.open(streamPrefix(trackId) + file) : null;
    if (!object) throw new ApiError(404, 'not_found', 'File not found');

    res.setHeader('Content-Type', file.endsWith('.m3u8') ? 'application/vnd.apple.mpegurl' : 'audio/mp4');
    res.setHeader('Cache-Control', 'private, max-age=31536000, immutable');
    if (object.length !== undefined) res.setHeader('Content-Length', object.length);
    // A listener skipping away closes the connection; that is not an error
    await pipeline(object.body, res).catch(() => undefined);
  }
}
