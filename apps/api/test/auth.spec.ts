import 'reflect-metadata';
import { Test } from '@nestjs/testing';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { ThrottlerGuard } from '@nestjs/throttler';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { PrismaService } from '../src/prisma.service';
import { setup } from '../src/setup';

const account = { email: 'listener@example.com', password: 'correct-horse-battery', displayName: 'Listener' };

const cookiesFrom = (res: request.Response) => ([] as string[]).concat(res.headers['set-cookie'] ?? []);
const cookie = (res: request.Response, name: string) =>
  cookiesFrom(res).find((c) => c.startsWith(`${name}=`))!.split(';')[0];

describe('auth', () => {
  let app: NestExpressApplication;
  let prisma: PrismaService;
  const http = () => request(app.getHttpServer());

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideGuard(ThrottlerGuard)
      .useValue({ canActivate: () => true })
      .compile();
    app = moduleRef.createNestApplication<NestExpressApplication>();
    setup(app);
    await app.init();
    prisma = app.get(PrismaService);
  });

  beforeEach(async () => {
    await prisma.user.deleteMany();
  });

  afterAll(async () => {
    await app.close();
  });

  const register = () => http().post('/api/v1/auth/register').send(account).expect(201);

  it('registers, sets httpOnly cookies and returns the profile', async () => {
    const res = await register();
    expect(res.body.user).toEqual({ id: expect.any(String), email: account.email, displayName: 'Listener' });
    for (const c of cookiesFrom(res)) expect(c).toContain('HttpOnly');

    const me = await http().get('/api/v1/me').set('Cookie', cookie(res, 'tb_access')).expect(200);
    expect(me.body.user.email).toBe(account.email);
  });

  it('stores a password hash, never the password', async () => {
    await register();
    const user = await prisma.user.findUniqueOrThrow({ where: { email: account.email } });
    expect(user.passwordHash.startsWith('$argon2id$')).toBe(true);
  });

  it('treats email as case-insensitive and rejects duplicates', async () => {
    await register();
    const dup = await http()
      .post('/api/v1/auth/register')
      .send({ ...account, email: '  LISTENER@Example.com ' })
      .expect(409);
    expect(dup.body.error).toMatchObject({ code: 'email_taken', requestId: expect.any(String) });
  });

  it('validates input', async () => {
    const res = await http().post('/api/v1/auth/register').send({ ...account, password: 'short' }).expect(400);
    expect(res.body.error.message).toBe('password: Use at least 8 characters');
  });

  it('signs in, and gives the same error for a wrong password and an unknown email', async () => {
    await register();
    const ok = await http().post('/api/v1/auth/login').send(account).expect(200);
    expect(cookie(ok, 'tb_access')).toBeTruthy();

    const wrong = await http().post('/api/v1/auth/login').send({ ...account, password: 'nope-nope' }).expect(401);
    const unknown = await http()
      .post('/api/v1/auth/login')
      .send({ ...account, email: 'nobody@example.com' })
      .expect(401);
    expect(wrong.body.error.message).toBe(unknown.body.error.message);
  });

  it('rejects requests without a valid access token', async () => {
    await http().get('/api/v1/me').expect(401);
    await http().get('/api/v1/me').set('Cookie', 'tb_access=forged').expect(401);
  });

  it('rotates the refresh token and signs the device out when an old one is replayed', async () => {
    const first = cookie(await register(), 'tb_refresh');
    const rotated = await http().post('/api/v1/auth/refresh').set('Cookie', first).expect(204);
    const second = cookie(rotated, 'tb_refresh');
    expect(second).not.toBe(first);

    // Age the revocation past the grace period, then replay the first token
    await prisma.refreshToken.updateMany({
      where: { revokedAt: { not: null } },
      data: { revokedAt: new Date(Date.now() - 60_000) },
    });
    await http().post('/api/v1/auth/refresh').set('Cookie', first).expect(401);
    await http().post('/api/v1/auth/refresh').set('Cookie', second).expect(401);
  });

  it('keeps the session when two refreshes race', async () => {
    const first = cookie(await register(), 'tb_refresh');
    const rotated = await http().post('/api/v1/auth/refresh').set('Cookie', first).expect(204);
    await http().post('/api/v1/auth/refresh').set('Cookie', first).expect(401);
    await http().post('/api/v1/auth/refresh').set('Cookie', cookie(rotated, 'tb_refresh')).expect(204);
  });

  it('revokes the refresh token on sign out', async () => {
    const refresh = cookie(await register(), 'tb_refresh');
    await http().post('/api/v1/auth/logout').set('Cookie', refresh).expect(204);
    await http().post('/api/v1/auth/refresh').set('Cookie', refresh).expect(401);
  });
});
