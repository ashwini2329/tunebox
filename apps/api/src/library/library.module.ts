import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { LibraryController } from './library.controller';
import { LibraryService } from './library.service';
import { PlaylistsController } from './playlists.controller';
import { PlaylistsService } from './playlists.service';

@Module({
  imports: [AuthModule],
  controllers: [LibraryController, PlaylistsController],
  providers: [LibraryService, PlaylistsService],
  exports: [LibraryService],
})
export class LibraryModule {}
