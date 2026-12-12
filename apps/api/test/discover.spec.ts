import 'reflect-metadata';
import { Test } from '@nestjs/testing';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { ThrottlerGuard } from '@nestjs/throttler';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { EventConsumers } from '../src/events/consumers';
import { EventQueue } from '../src/events/event-queue';
import { OutboxRelay } from '../src/events/outbox-relay';
import { PrismaService } from '../src/prisma.service';
import { setup } from '../src/setup';

type Section = { id: string; tracks: { title: string; plays: number }[] };

describe('events, play counts, home feed and radio', () => {
  let app: NestExpressApplication;
  let prisma: PrismaService;
  let consumers: EventConsumers;
  let relay: OutboxRelay;
  let alice: string;
  let bob: string;
  const ids: Record<string, string> = {};
  const http = () => request(app.getHttpServer());

  const signUp = async (email: string) => {
    const res = await http()
      .post('/api/v1/auth/register')
      .send({ email, password: 'correct-horse-battery', displayName: 'Tester' })
      .expect(201);
    return ([] as string[]).concat(res.headers['set-cookie'] ?? []).find((c) => c.startsWith('tb_access='))!;
  };
  const send = (cookie: string, events: object[]) =>
    http().post('/api/v1/events/batch').set('Cookie', cookie).send({ events });
  const event = (title: string, type: 'play' | 'skip' = 'play', msPlayed = type === 'play' ? 31_000 : 4_000) => ({
    eventId: randomUUID(),
    type,
    trackId: ids[title],
    msPlayed,
  });
  /** Reports events and lets the relay and consumers catch up, as the worker would. */
  const report = async (cookie: string, ...events: object[]) => {
    const res = await send(cookie, events).expect(200);
    await relay.relayOnce();
    return res.body;
  };
  const home = async (cookie = alice) =>
    ((await http().get('/api/v1/home').set('Cookie', cookie).expect(200)).body.sections as Section[]);
  const section = (sections: Section[], id: string) => sections.find((s) => s.id === id)?.tracks.map((t) => t.title);
  const radio = async (seed: string, exclude: string[] = [], cookie = alice) =>
    (
      (await http()
        .get('/api/v1/radio')
        .query({ seed: ids[seed], exclude: exclude.map((t) => ids[t]).join(',') })
        .set('Cookie', cookie)
        .expect(200)).body.tracks as { title: string }[]
    ).map((t) => t.title);

  beforeAll(async () => {
    const queue = { publish: async (_id: string, e: { type: string; payload: unknown }) => consumers.handle(e) };
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideGuard(ThrottlerGuard)
      .useValue({ canActivate: () => true })
      .overrideProvider(EventQueue)
      .useValue(queue)
      .compile();
    app = moduleRef.createNestApplication<NestExpressApplication>();
    setup(app);
    await app.init();
    prisma = app.get(PrismaService);
    consumers = app.get(EventConsumers);
    relay = app.get(OutboxRelay);

    await prisma.user.deleteMany();
    await prisma.artist.deleteMany();
    alice = await signUp('alice@example.com');
    bob = await signUp('bob@example.com');
    const owner = await prisma.user.findUniqueOrThrow({ where: { email: 'alice@example.com' } });

    // Three artists, three tracks for two of them
    const catalog: Record<string, string[]> = {
      Neon: ['Neon 1', 'Neon 2', 'Neon 3'],
      Harbor: ['Harbor 1', 'Harbor 2', 'Harbor 3'],
      Solo: ['Solo 1'],
      Skippy: ['Skip 1'],
    };
    for (const [artist, titles] of Object.entries(catalog)) {
      const { id: artistId } = await prisma.artist.create({ data: { name: artist } });
      for (const title of titles) {
        const track = await prisma.track.create({
          data: {
            uploaderId: owner.id,
            title,
            license: 'own',
            status: 'PUBLISHED',
            durationMs: 120_000,
            artists: { create: { artistId } },
          },
        });
        ids[title] = track.id;
      }
    }
  });

  afterAll(async () => {
    await prisma.user.deleteMany();
    await prisma.artist.deleteMany();
    await app.close();
  });

  it('counts a play once, however many times it is delivered', async () => {
    const play = event('Neon 1');
    expect(await report(alice, play)).toEqual({ accepted: 1, ignored: 0 });
    // The client retries after a timeout, and the queue delivers the same job again
    expect(await report(alice, play)).toEqual({ accepted: 0, ignored: 1 });
    const row = await prisma.outboxEvent.findFirstOrThrow({ where: { aggregateId: play.eventId } });
    await consumers.handle({ type: row.type, payload: row.payload });

    expect(await prisma.playbackEvent.count({ where: { id: play.eventId } })).toBe(1);
    expect(await prisma.trackStats.findUnique({ where: { trackId: ids['Neon 1'] } })).toMatchObject({ plays: 1, skips: 0 });
    expect(await prisma.playHistory.count({ where: { trackId: ids['Neon 1'] } })).toBe(1);
    expect(await prisma.outboxEvent.count({ where: { publishedAt: null } })).toBe(0);

    const tracks = (await http().get('/api/v1/tracks').set('Cookie', bob)).body.tracks as { title: string; plays: number }[];
    expect(tracks.find((t) => t.title === 'Neon 1')?.plays).toBe(1);
    expect(tracks.find((t) => t.title === 'Neon 2')?.plays).toBe(0);
  });

  it('counts skips separately and ignores events that cannot be real', async () => {
    const result = await report(
      alice,
      event('Skip 1', 'skip'),
      event('Neon 3', 'play', 5_000), // too short to count as a play
      event('Neon 3', 'play', 500_000), // longer than the track
      { ...event('Neon 3'), trackId: randomUUID() }, // no such track
      { eventId: 'not-a-uuid', type: 'play', trackId: ids['Neon 3'], msPlayed: 40_000 },
      { nonsense: true },
    );
    expect(result).toEqual({ accepted: 1, ignored: 5 });
    expect(await prisma.trackStats.findUnique({ where: { trackId: ids['Skip 1'] } })).toMatchObject({ plays: 0, skips: 1 });
    expect(await prisma.trackStats.findUnique({ where: { trackId: ids['Neon 3'] } })).toBeNull();

    await http().post('/api/v1/events/batch').set('Cookie', alice).send({ events: [] }).expect(400);
    await http().post('/api/v1/events/batch').send({ events: [event('Neon 1')] }).expect(401);
  });

  it('survives an event for a track that was deleted meanwhile', async () => {
    const play = event('Solo 1');
    await send(alice, [play]).expect(200);
    await prisma.track.delete({ where: { id: ids['Solo 1'] } });
    await expect(relay.relayOnce()).resolves.toBeGreaterThan(0);
  });

  it('changes the home feed as the listener listens', async () => {
    // A new listener has no history, so there is nothing personal yet
    const fresh = await home(bob);
    expect(section(fresh, 'for-you')).toBeUndefined();
    expect(section(fresh, 'jump-back')).toBeUndefined();
    expect(section(fresh, 'new')?.length).toBeGreaterThan(0);

    // Alice has played Neon 1 today, so it moves to "jump back in" and out of the recommendations
    const before = await home(alice);
    expect(section(before, 'jump-back')).toEqual(['Neon 1']);
    expect(section(before, 'for-you')).not.toContain('Neon 1');
    expect(section(before, 'for-you')).toEqual(expect.arrayContaining(['Neon 3']));
    expect(section(before, 'for-you')).not.toContain('Harbor 1');
    expect(section(before, 'trending')).toEqual(['Neon 1']);

    // Listening to a second artist brings that artist's other tracks in
    await report(alice, event('Harbor 1'), event('Harbor 1'));
    const after = await home(alice);
    expect(section(after, 'jump-back')).toEqual(['Harbor 1', 'Neon 1']);
    expect(section(after, 'for-you')).toEqual(expect.arrayContaining(['Harbor 2', 'Harbor 3']));
    expect(section(after, 'trending')?.[0]).toBe('Harbor 1');
  });

  it('recommends less of what the listener skips', async () => {
    const wanted = (await home(alice)).find((s) => s.id === 'for-you')!.tracks.map((t) => t.title);
    expect(wanted).toContain('Harbor 2');
    await report(alice, event('Harbor 2', 'skip'), event('Harbor 2', 'skip'));
    expect(section(await home(alice), 'for-you')).not.toContain('Harbor 2');
  });

  it('plays an endless radio from a seed, without repeats until it must', async () => {
    const first = await radio('Neon 1');
    expect(first).not.toContain('Neon 1');
    // Same-artist tracks rank first
    expect(first.slice(0, 2).sort()).toEqual(['Neon 2', 'Neon 3']);
    expect(new Set(first).size).toBe(first.length);

    // Everything is already queued: it still answers, avoiding only the latest few
    const everything = ['Neon 1', 'Neon 2', 'Neon 3', 'Harbor 1', 'Harbor 2', 'Harbor 3'];
    const again = await radio('Neon 1', everything);
    expect(again.length).toBeGreaterThan(0);
    expect(again).not.toContain('Harbor 2');
    expect(again).not.toContain('Harbor 3');

    // Skipped tracks fall behind the others
    await report(alice, event('Neon 3', 'skip'), event('Neon 3', 'skip'));
    expect((await radio('Neon 1')).slice(0, 1)).toEqual(['Neon 2']);

    await http().get('/api/v1/radio').query({ seed: randomUUID() }).set('Cookie', alice).expect(404);
    await http().get('/api/v1/radio').query({ seed: 'nope' }).set('Cookie', alice).expect(400);
  });
});
