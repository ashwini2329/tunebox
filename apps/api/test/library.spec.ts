import 'reflect-metadata';
import { Test } from '@nestjs/testing';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { ThrottlerGuard } from '@nestjs/throttler';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { keyBetween } from '../src/library/position-key';
import { PrismaService } from '../src/prisma.service';
import { setup } from '../src/setup';

describe('position keys', () => {
  it('always sort between their neighbours, wherever items are inserted', () => {
    const keys: string[] = [];
    let seed = 1;
    const random = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
    for (let i = 0; i < 2000; i++) {
      // Mostly appends and prepends, which stress key growth, plus random inserts
      const pick = random();
      const at = pick < 0.3 ? 0 : pick < 0.6 ? keys.length : Math.floor(random() * (keys.length + 1));
      const key = keyBetween(keys[at - 1] ?? '', keys[at] ?? null);
      expect(key.endsWith('0')).toBe(false);
      keys.splice(at, 0, key);
    }
    expect(new Set(keys).size).toBe(keys.length);
    expect([...keys].sort()).toEqual(keys);
  });
});

describe('library and playlists', () => {
  let app: NestExpressApplication;
  let prisma: PrismaService;
  let alice: string;
  let bob: string;
  let ids: string[];
  const http = () => request(app.getHttpServer());

  const signUp = async (email: string) => {
    const res = await http()
      .post('/api/v1/auth/register')
      .send({ email, password: 'correct-horse-battery', displayName: 'Tester' })
      .expect(201);
    return ([] as string[]).concat(res.headers['set-cookie'] ?? []).find((c) => c.startsWith('tb_access='))!;
  };

  const as = (cookie: string) => ({
    get: (path: string) => http().get(`/api/v1${path}`).set('Cookie', cookie),
    post: (path: string, body: object) => http().post(`/api/v1${path}`).set('Cookie', cookie).send(body),
    put: (path: string, body?: object) => http().put(`/api/v1${path}`).set('Cookie', cookie).send(body),
    patch: (path: string, body: object) => http().patch(`/api/v1${path}`).set('Cookie', cookie).send(body),
    delete: (path: string) => http().delete(`/api/v1${path}`).set('Cookie', cookie),
  });

  const titles = (rows: { title: string }[]) => rows.map((t) => t.title);

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideGuard(ThrottlerGuard)
      .useValue({ canActivate: () => true })
      .compile();
    app = moduleRef.createNestApplication<NestExpressApplication>();
    setup(app);
    await app.init();
    prisma = app.get(PrismaService);
    await prisma.user.deleteMany();
    alice = await signUp('alice@example.com');
    bob = await signUp('bob@example.com');

    const user = await prisma.user.findUniqueOrThrow({ where: { email: 'alice@example.com' } });
    ids = [];
    for (const title of ['One', 'Two', 'Three']) {
      const track = await prisma.track.create({
        data: { uploaderId: user.id, title, license: 'own', status: 'PUBLISHED', durationMs: 60_000 },
      });
      ids.push(track.id);
    }
  });

  afterAll(async () => {
    await prisma.user.deleteMany();
    await app.close();
  });

  it('keeps likes per user, newest first, across sign-ins', async () => {
    await as(alice).put(`/me/library/tracks/${ids[0]}`).expect(204);
    await as(alice).put(`/me/library/tracks/${ids[1]}`).expect(204);
    await as(alice).put(`/me/library/tracks/${ids[0]}`).expect(204);

    const again = await http()
      .post('/api/v1/auth/login')
      .send({ email: 'alice@example.com', password: 'correct-horse-battery' })
      .expect(200);
    const cookie = ([] as string[]).concat(again.headers['set-cookie'] ?? []).find((c) => c.startsWith('tb_access='))!;
    expect(titles((await as(cookie).get('/me/library/tracks')).body.tracks)).toEqual(['Two', 'One']);
    expect((await as(bob).get('/me/library/tracks')).body.tracks).toEqual([]);

    const all = (await as(alice).get('/tracks')).body.tracks;
    expect(all.map((t: { liked: boolean }) => t.liked)).toEqual([false, true, true]);

    await as(alice).delete(`/me/library/tracks/${ids[1]}`).expect(204);
    expect(titles((await as(alice).get('/me/library/tracks')).body.tracks)).toEqual(['One']);
    await as(alice).put('/me/library/tracks/0192f000-0000-7000-8000-000000000000').expect(404);
  });

  it('adds, moves and removes playlist tracks, rejecting stale versions', async () => {
    const created = await as(alice).post('/playlists', { title: 'Road trip' }).expect(201);
    const { id } = created.body.playlist;
    const edit = (body: object, cookie = alice) => as(cookie).patch(`/playlists/${id}/items`, body);
    const names = (res: { body: { playlist: { items: { track: { title: string } }[] } } }) =>
      res.body.playlist.items.map((i) => i.track.title);

    let res = await edit({ op: 'add', version: 0, trackId: ids[0] }).expect(200);
    res = await edit({ op: 'add', version: 1, trackId: ids[1] }).expect(200);
    res = await edit({ op: 'add', version: 2, trackId: ids[2] }).expect(200);
    expect(names(res)).toEqual(['One', 'Two', 'Three']);

    const [first, , third] = res.body.playlist.items;
    res = await edit({ op: 'move', version: 3, itemId: third.id, toIndex: 0 }).expect(200);
    expect(names(res)).toEqual(['Three', 'One', 'Two']);
    res = await edit({ op: 'move', version: 4, itemId: third.id, toIndex: 99 }).expect(200);
    expect(names(res)).toEqual(['One', 'Two', 'Three']);

    const stale = await edit({ op: 'remove', version: 3, itemId: first.id }).expect(409);
    expect(stale.body.error.code).toBe('version_conflict');
    res = await edit({ op: 'remove', version: 5, itemId: first.id }).expect(200);
    expect(names(res)).toEqual(['Two', 'Three']);

    // A failed edit must not use up a version
    await edit({ op: 'remove', version: 6, itemId: first.id }).expect(404);
    await edit({ op: 'add', version: 6, trackId: ids[0] }).expect(200);

    // Nobody else can see or change it
    await as(bob).get(`/playlists/${id}`).expect(404);
    await edit({ op: 'add', version: 7, trackId: ids[0] }, bob).expect(404);
    await as(bob).patch(`/playlists/${id}`, { title: 'Mine now' }).expect(404);
    await as(bob).delete(`/playlists/${id}`).expect(404);

    await as(alice).patch(`/playlists/${id}`, { title: 'Long drive' }).expect(204);
    expect((await as(alice).get('/playlists')).body.playlists).toMatchObject([{ title: 'Long drive', trackCount: 3 }]);
  });

  it('lists each recently played track once', async () => {
    // The events pipeline writes these rows; here they are put in place directly
    const user = await prisma.user.findUniqueOrThrow({ where: { email: 'alice@example.com' } });
    // Distinct times: rows created in the same millisecond have no order
    const base = Date.now() - 60_000;
    for (const [i, trackId] of [ids[0], ids[1], ids[0]].entries()) {
      await prisma.playHistory.create({ data: { userId: user.id, trackId, playedAt: new Date(base + i * 1000) } });
    }
    expect(titles((await as(alice).get('/me/history')).body.tracks)).toEqual(['One', 'Two']);
    expect((await as(bob).get('/me/history')).body.tracks).toEqual([]);
  });

  it('saves the queue and drops deleted tracks from everything', async () => {
    await as(alice).put('/me/queue', { trackIds: [ids[0], ids[1], ids[2]], currentIndex: 2 }).expect(204);
    let queue = (await as(alice).get('/me/queue')).body;
    expect(titles(queue.tracks)).toEqual(['One', 'Two', 'Three']);
    expect(queue.currentIndex).toBe(2);
    expect((await as(bob).get('/me/queue')).body.tracks).toEqual([]);

    await as(alice).put(`/me/library/tracks/${ids[1]}`).expect(204);
    await as(alice).delete(`/tracks/${ids[1]}`).expect(204);

    queue = (await as(alice).get('/me/queue')).body;
    expect(titles(queue.tracks)).toEqual(['One', 'Three']);
    expect(queue.currentIndex).toBe(1);
    expect(titles((await as(alice).get('/me/history')).body.tracks)).toEqual(['One']);
    expect(titles((await as(alice).get('/me/library/tracks')).body.tracks)).toEqual(['One']);
    const [playlist] = (await as(alice).get('/playlists')).body.playlists;
    expect(playlist.trackCount).toBe(2);
  });
});
