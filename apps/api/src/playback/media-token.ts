import { createHmac, timingSafeEqual } from 'node:crypto';
import { env } from '../env';

export const MEDIA_TTL_SECONDS = 4 * 60 * 60;

const sign = (trackId: string, expires: number) =>
  createHmac('sha256', env.JWT_SECRET).update(`media:${trackId}:${expires}`).digest('base64url');

/** Grants read access to one track's files until it expires. */
export function createMediaToken(trackId: string, now = Date.now()) {
  const expires = Math.floor(now / 1000) + MEDIA_TTL_SECONDS;
  return { token: `${expires}.${sign(trackId, expires)}`, expiresAt: new Date(expires * 1000) };
}

export function verifyMediaToken(trackId: string, token: string, now = Date.now()): boolean {
  const [expiresText, signature, extra] = token.split('.');
  const expires = Number(expiresText);
  if (!signature || extra !== undefined || !Number.isInteger(expires) || expires * 1000 <= now) return false;
  const expected = Buffer.from(sign(trackId, expires));
  const given = Buffer.from(signature);
  return expected.length === given.length && timingSafeEqual(expected, given);
}
