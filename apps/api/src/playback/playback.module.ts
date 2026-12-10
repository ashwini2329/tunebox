import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { MediaController } from './media.controller';
import { PlaybackController } from './playback.controller';

@Module({
  imports: [AuthModule],
  controllers: [PlaybackController, MediaController],
})
export class PlaybackModule {}
