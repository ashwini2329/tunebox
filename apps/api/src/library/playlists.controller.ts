import { Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post, Req, UseGuards } from '@nestjs/common';
import { AuthedRequest, AuthGuard } from '../auth/auth.guard';
import { ZodPipe } from '../common/zod.pipe';
import { EditInput, editSchema, titleSchema } from './library.schemas';
import { PlaylistsService } from './playlists.service';

@Controller('playlists')
@UseGuards(AuthGuard)
export class PlaylistsController {
  constructor(private readonly playlists: PlaylistsService) {}

  @Get()
  async list(@Req() req: AuthedRequest) {
    return { playlists: await this.playlists.list(req.userId) };
  }

  @Post()
  async create(@Req() req: AuthedRequest, @Body(new ZodPipe(titleSchema)) body: { title: string }) {
    return { playlist: await this.playlists.create(req.userId, body.title) };
  }

  @Get(':id')
  async get(@Req() req: AuthedRequest, @Param('id', ParseUUIDPipe) id: string) {
    return { playlist: await this.playlists.get(req.userId, id) };
  }

  @Patch(':id')
  @HttpCode(204)
  async rename(
    @Req() req: AuthedRequest,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodPipe(titleSchema)) body: { title: string },
  ) {
    await this.playlists.rename(req.userId, id, body.title);
  }

  @Delete(':id')
  @HttpCode(204)
  async remove(@Req() req: AuthedRequest, @Param('id', ParseUUIDPipe) id: string) {
    await this.playlists.remove(req.userId, id);
  }

  @Patch(':id/items')
  async edit(
    @Req() req: AuthedRequest,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodPipe(editSchema)) body: EditInput,
  ) {
    return { playlist: await this.playlists.edit(req.userId, id, body) };
  }
}
