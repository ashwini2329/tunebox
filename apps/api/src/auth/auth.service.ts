import { Injectable } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { Prisma } from '@prisma/client';
import * as argon2 from 'argon2';
import { createHash, randomBytes } from 'node:crypto';
import { ApiError } from '../common/errors';
import { PrismaService } from '../prisma.service';
import type { LoginInput, RegisterInput } from './auth.schemas';

export const ACCESS_TTL_SECONDS = 15 * 60;
export const REFRESH_TTL_SECONDS = 30 * 24 * 60 * 60;
/** Two tabs can refresh at once; a token rotated this recently is not treated as stolen. */
const REUSE_GRACE_MS = 10_000;

export type PublicUser = { id: string; email: string; displayName: string };
export type Tokens = { accessToken: string; refreshToken: string };

const hashToken = (token: string) => createHash('sha256').update(token).digest('hex');
const toPublic = (u: PublicUser): PublicUser => ({ id: u.id, email: u.email, displayName: u.displayName });
const sessionExpired = () => new ApiError(401, 'session_expired', 'Please sign in again');

@Injectable()
export class AuthService {
  /** Verified against when the email is unknown, so both failures take similar time. */
  private readonly dummyHash = argon2.hash(randomBytes(32).toString('hex'));

  constructor(
    private readonly prisma: PrismaService,
    private readonly jwt: JwtService,
  ) {}

  async register(input: RegisterInput, deviceName: string) {
    const passwordHash = await argon2.hash(input.password);
    try {
      const user = await this.prisma.user.create({
        data: { email: input.email, displayName: input.displayName, passwordHash },
      });
      return { user: toPublic(user), tokens: await this.startSession(user.id, deviceName) };
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        throw new ApiError(409, 'email_taken', 'An account with this email already exists');
      }
      throw error;
    }
  }

  async login(input: LoginInput, deviceName: string) {
    const user = await this.prisma.user.findUnique({ where: { email: input.email } });
    const valid = await argon2.verify(user?.passwordHash ?? (await this.dummyHash), input.password);
    if (!user || user.deletedAt || !valid) {
      throw new ApiError(401, 'invalid_credentials', 'Wrong email or password');
    }
    return { user: toPublic(user), tokens: await this.startSession(user.id, deviceName) };
  }

  /** Each refresh token works once. Presenting an old one signs that device out. */
  async refresh(refreshToken: string | undefined): Promise<Tokens> {
    if (!refreshToken) throw sessionExpired();

    const stored = await this.prisma.refreshToken.findUnique({
      where: { tokenHash: hashToken(refreshToken) },
      include: { device: { include: { user: true } } },
    });
    if (!stored || stored.expiresAt <= new Date() || stored.device.user.deletedAt) throw sessionExpired();

    if (stored.revokedAt) {
      if (Date.now() - stored.revokedAt.getTime() > REUSE_GRACE_MS) {
        await this.revokeDevice(stored.deviceId);
      }
      throw sessionExpired();
    }

    // Conditional update: only one of two simultaneous requests can win
    const claimed = await this.prisma.refreshToken.updateMany({
      where: { id: stored.id, revokedAt: null },
      data: { revokedAt: new Date() },
    });
    if (claimed.count !== 1) throw sessionExpired();

    await this.prisma.device.update({ where: { id: stored.deviceId }, data: { lastSeenAt: new Date() } });
    return this.issueTokens(stored.device.userId, stored.deviceId);
  }

  async logout(refreshToken: string | undefined) {
    if (!refreshToken) return;
    const stored = await this.prisma.refreshToken.findUnique({ where: { tokenHash: hashToken(refreshToken) } });
    if (stored) await this.revokeDevice(stored.deviceId);
  }

  async me(userId: string): Promise<PublicUser> {
    const user = await this.prisma.user.findUnique({ where: { id: userId } });
    if (!user || user.deletedAt) throw sessionExpired();
    return toPublic(user);
  }

  private async startSession(userId: string, deviceName: string) {
    const device = await this.prisma.device.create({ data: { userId, name: deviceName.slice(0, 200) } });
    return this.issueTokens(userId, device.id);
  }

  private async issueTokens(userId: string, deviceId: string): Promise<Tokens> {
    const refreshToken = randomBytes(32).toString('base64url');
    await this.prisma.refreshToken.create({
      data: {
        deviceId,
        tokenHash: hashToken(refreshToken),
        expiresAt: new Date(Date.now() + REFRESH_TTL_SECONDS * 1000),
      },
    });
    const accessToken = await this.jwt.signAsync({ sub: userId, did: deviceId });
    return { accessToken, refreshToken };
  }

  private revokeDevice(deviceId: string) {
    return this.prisma.refreshToken.updateMany({
      where: { deviceId, revokedAt: null },
      data: { revokedAt: new Date() },
    });
  }
}
