import { Module } from '@nestjs/common';
import { JwtModule } from '@nestjs/jwt';
import { ThrottlerModule } from '@nestjs/throttler';
import { env } from '../env';
import { AuthController } from './auth.controller';
import { AuthGuard } from './auth.guard';
import { ACCESS_TTL_SECONDS, AuthService } from './auth.service';

@Module({
  imports: [
    JwtModule.register({
      secret: env.JWT_SECRET,
      signOptions: { expiresIn: ACCESS_TTL_SECONDS },
      verifyOptions: { algorithms: ['HS256'] },
    }),
    ThrottlerModule.forRoot([{ limit: 10, ttl: 60_000 }]),
  ],
  controllers: [AuthController],
  providers: [AuthService, AuthGuard],
  // Other modules protect their routes with the same guard and rate limiter
  exports: [AuthGuard, JwtModule, ThrottlerModule],
})
export class AuthModule {}
