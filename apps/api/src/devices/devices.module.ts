import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { DevicesGateway } from './devices.gateway';
import { DevicesService } from './devices.service';

@Module({
  imports: [AuthModule],
  providers: [DevicesService, DevicesGateway],
  exports: [DevicesService],
})
export class DevicesModule {}
