import { Module } from '@nestjs/common';
import { AuthModule } from './auth/auth.module';
import { HealthController } from './health.controller';
import { DevicesModule } from './devices/devices.module';
import { DiscoverModule } from './discover/discover.module';
import { EventsModule } from './events/events.module';
import { LibraryModule } from './library/library.module';
import { PlaybackModule } from './playback/playback.module';
import { PrismaModule } from './prisma.service';
import { SearchModule } from './search/search.module';
import { StorageModule } from './storage/storage.service';
import { TracksModule } from './tracks/tracks.module';

// Modules are the future service boundaries: catalog, playback, library, search...
@Module({
  imports: [PrismaModule, StorageModule, AuthModule, TracksModule, PlaybackModule, LibraryModule, SearchModule, EventsModule, DiscoverModule, DevicesModule],
  controllers: [HealthController],
})
export class AppModule {}
