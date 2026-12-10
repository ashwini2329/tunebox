import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { TranscodeQueue } from '../transcode/queue';
import { TracksController } from './tracks.controller';
import { TracksService } from './tracks.service';

@Module({
  imports: [AuthModule],
  controllers: [TracksController],
  providers: [TracksService, TranscodeQueue],
})
export class TracksModule {}
