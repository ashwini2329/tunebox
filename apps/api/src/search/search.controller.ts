import { Controller, Get, Param, ParseUUIDPipe, Query, Req, UseGuards } from '@nestjs/common';
import { z } from 'zod';
import { AuthedRequest, AuthGuard } from '../auth/auth.guard';
import { ZodPipe } from '../common/zod.pipe';
import { SearchInput, searchSchema } from './search.schemas';
import { SearchService } from './search.service';

const suggestSchema = z.object({ q: z.string().trim().max(100).default('') });

@Controller()
@UseGuards(AuthGuard)
export class SearchController {
  constructor(private readonly search: SearchService) {}

  @Get('search')
  find(@Req() req: AuthedRequest, @Query(new ZodPipe(searchSchema)) query: SearchInput) {
    return this.search.search(req.userId, query);
  }

  @Get('search/suggest')
  async suggest(@Query(new ZodPipe(suggestSchema)) query: { q: string }) {
    return { suggestions: await this.search.suggest(query.q) };
  }

  @Get('artists/:id')
  artist(@Req() req: AuthedRequest, @Param('id', ParseUUIDPipe) id: string) {
    return this.search.artist(req.userId, id);
  }
}
