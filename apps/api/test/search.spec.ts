import 'reflect-metadata';
import { Test } from '@nestjs/testing';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { ThrottlerGuard } from '@nestjs/throttler';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { PrismaService } from '../src/prisma.service';
import { setup } from '../src/setup';

describe('search', () => {
  let app: NestExpressApplication;
  let prisma: PrismaService;
  let alice: string;
  let bob: string;
  let aliceId: string;
  const http = () => request(app.getHttpServer());

  const signUp = async (email: string) => {
    const res = await http()
      .post('/api/v1/auth/register')
      .send({ email, password: 'correct-horse-battery', displayName: 'Tester' })
      .expect(201);
    return ([] as string[]).concat(res.headers['set-cookie'] ?? []).find((c) => c.startsWith('tb_access='))!;
  };

  const find = async (q: string, cookie = alice, types?: string) => {
    const res = await http()
      .get('/api/v1/search')
      .query({ q, ...(types ? { types } : {}) })
      .set('Cookie', cookie)
      .expect(200);
    return res.body as {
      tracks: { title: string }[];
      artists: { id: string; name: string; trackCount: number }[];
      playlists: { title: string }[];
    };
  };
  const titles = async (q: string) => (await find(q)).tracks.map((t) => t.title);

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
    await prisma.artist.deleteMany();
    alice = await signUp('alice@example.com');
    bob = await signUp('bob@example.com');
    aliceId = (await prisma.user.findUniqueOrThrow({ where: { email: 'alice@example.com' } })).id;

    // One artist row per name, shared by their tracks
    const artists = new Map<string, string>();
    for (const [title, artist, status] of [
      ['Night Drive', 'Neon Harbor', 'PUBLISHED'],
      ['Morning Steps', 'Neon Harbor', 'PUBLISHED'],
      ['Rain Loop', 'Cloud Atlas Quartet', 'PUBLISHED'],
      ['Summer Rain', 'Cloud Atlas Quartet', 'PUBLISHED'],
      ['Unreleased Demo', 'Neon Harbor', 'PROCESSING'],
      ['100% Pure', 'Café Tacvba', 'PUBLISHED'],
    ] as const) {
      if (!artists.has(artist)) artists.set(artist, (await prisma.artist.create({ data: { name: artist } })).id);
      await prisma.track.create({
        data: {
          uploaderId: aliceId,
          title,
          license: 'own',
          status,
          durationMs: 60_000,
          artists: { create: { artistId: artists.get(artist)! } },
        },
      });
    }
    await prisma.playlist.create({ data: { ownerId: aliceId, title: 'Night shift mix' } });
  });

  afterAll(async () => {
    await prisma.user.deleteMany();
    await prisma.artist.deleteMany();
    await app.close();
  });

  it('finds tracks by title, by artist, and by part of a word', async () => {
    expect(await titles('Night Drive')).toEqual(['Night Drive']);
    expect(await titles('rain')).toEqual(expect.arrayContaining(['Rain Loop', 'Summer Rain']));
    expect((await titles('neon harbor')).slice(0, 2).sort()).toEqual(['Morning Steps', 'Night Drive']);
    expect(await titles('steps')).toEqual(['Morning Steps']);
  });

  it('still finds them when the query is misspelled', async () => {
    expect(await titles('nigth drive')).toContain('Night Drive');
    expect(await titles('mornin stepps')).toContain('Morning Steps');
    expect((await find('neon harbour')).artists.map((a) => a.name)).toEqual(['Neon Harbor']);
    // Two neighbouring letters swapped, even in a short word
    expect(await titles('rian')).toEqual(expect.arrayContaining(['Rain Loop', 'Summer Rain']));
    expect(await titles('nihgt')).toContain('Night Drive');
    expect(await titles('quartett')).toEqual(expect.arrayContaining(['Rain Loop', 'Summer Rain']));
  });

  it('ranks closer matches first and ignores unrelated words', async () => {
    expect((await titles('rain loop'))[0]).toBe('Rain Loop');
    expect((await titles('rai'))[0]).toBeDefined();
    expect(await titles('zzzzqq')).toEqual([]);
    expect((await find('a')).tracks).toEqual([]);
  });

  it('treats search characters as plain text', async () => {
    expect(await titles('100%')).toEqual(['100% Pure']);
    expect(await titles('%')).toEqual([]);
    expect(await titles('_')).toEqual([]);
    expect(await titles("'; DROP TABLE tracks; --")).toEqual([]);
  });

  it('only returns published tracks', async () => {
    expect(await titles('unreleased demo')).toEqual([]);
    expect((await find('neon harbor')).artists[0].trackCount).toBe(2);
  });

  it('shows playlists only to their owner, and honours the type filter', async () => {
    expect((await find('night shift')).playlists.map((p) => p.title)).toEqual(['Night shift mix']);
    expect((await find('night shift', bob)).playlists).toEqual([]);
    const onlyArtists = await find('neon', alice, 'artists');
    expect(onlyArtists.tracks).toEqual([]);
    expect(onlyArtists.artists.length).toBe(1);
    await http().get('/api/v1/search').query({ q: 'neon', types: 'nonsense' }).set('Cookie', alice).expect(400);
  });

  it('suggests titles and artists, and lists an artist\'s tracks', async () => {
    const res = await http().get('/api/v1/search/suggest').query({ q: 'neo' }).set('Cookie', alice).expect(200);
    expect(res.body.suggestions).toContain('Neon Harbor');
    const { suggestions } = (await http().get('/api/v1/search/suggest').query({ q: 'rain' }).set('Cookie', alice)).body;
    expect(suggestions).toEqual(expect.arrayContaining(['Rain Loop', 'Summer Rain']));

    const [artist] = (await find('cloud atlas')).artists;
    const page = await http().get(`/api/v1/artists/${artist.id}`).set('Cookie', alice).expect(200);
    expect(page.body.tracks.map((t: { title: string }) => t.title).sort()).toEqual(['Rain Loop', 'Summer Rain']);
    await http().get('/api/v1/artists/0192f000-0000-7000-8000-000000000000').set('Cookie', alice).expect(404);
    await http().get('/api/v1/search').query({ q: 'rain' }).expect(401);
  });
});
