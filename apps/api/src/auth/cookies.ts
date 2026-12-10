import type { CookieOptions, Response } from 'express';
import { env } from '../env';
import { ACCESS_TTL_SECONDS, REFRESH_TTL_SECONDS, Tokens } from './auth.service';

export const ACCESS_COOKIE = 'tb_access';
export const REFRESH_COOKIE = 'tb_refresh';

const base: CookieOptions = { httpOnly: true, sameSite: 'lax', secure: env.COOKIE_SECURE };
const access: CookieOptions = { ...base, path: '/' };
// The refresh token is only ever sent to the auth endpoints
const refresh: CookieOptions = { ...base, path: '/api/v1/auth' };

export function setAuthCookies(res: Response, tokens: Tokens) {
  res.cookie(ACCESS_COOKIE, tokens.accessToken, { ...access, maxAge: ACCESS_TTL_SECONDS * 1000 });
  res.cookie(REFRESH_COOKIE, tokens.refreshToken, { ...refresh, maxAge: REFRESH_TTL_SECONDS * 1000 });
}

export function clearAuthCookies(res: Response) {
  res.clearCookie(ACCESS_COOKIE, access);
  res.clearCookie(REFRESH_COOKIE, refresh);
}
