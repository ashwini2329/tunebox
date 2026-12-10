import { CanActivate, ExecutionContext, Injectable } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import type { Request } from 'express';
import { ApiError } from '../common/errors';
import { ACCESS_COOKIE } from './cookies';

export type AuthedRequest = Request & { userId: string };

@Injectable()
export class AuthGuard implements CanActivate {
  constructor(private readonly jwt: JwtService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const req = context.switchToHttp().getRequest<AuthedRequest>();
    const token: string | undefined = req.cookies?.[ACCESS_COOKIE];
    if (token) {
      try {
        const payload = await this.jwt.verifyAsync<{ sub: string }>(token);
        req.userId = payload.sub;
        return true;
      } catch {
        // fall through to the same error as a missing token
      }
    }
    throw new ApiError(401, 'unauthorized', 'Please sign in');
  }
}
