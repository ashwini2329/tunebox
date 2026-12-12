import 'reflect-metadata';
import { Test } from '@nestjs/testing';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { ThrottlerGuard } from '@nestjs/throttler';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { WebSocket } from 'ws';
import { AppModule } from '../src/app.module';
import { PrismaService } from '../src/prisma.service';
import { setup } from '../src/setup';

type Msg = { type: string; [key: string]: any }; // eslint-disable-line @typescript-eslint/no-explicit-any

/** A device in the test: collects what the server sends and lets a test wait for a message. */
class Device {
  readonly inbox: Msg[] = [];
  private seq = 0;
  constructor(readonly ws: WebSocket, readonly id: string) {
    ws.on('message', (data) => this.inbox.push(JSON.parse(data.toString())));
  }
  send(message: object, seq = ++this.seq) {
    this.ws.send(JSON.stringify({ ...message, seq }));
  }
  async next(match: (m: Msg) => boolean, from = 0): Promise<Msg> {
    for (let i = 0; i < 100; i++) {
      const found = this.inbox.slice(from).find(match);
      if (found) return found;
      await new Promise((r) => setTimeout(r, 30));
    }
    throw new Error(`No matching message. Got: ${JSON.stringify(this.inbox.slice(from))}`);
  }
  async quiet(match: (m: Msg) => boolean, from = this.inbox.length) {
    await new Promise((r) => setTimeout(r, 250));
    expect(this.inbox.slice(from).filter(match)).toEqual([]);
  }
  close() {
    this.ws.close();
  }
}

describe('device control over WebSocket', () => {
  let app: NestExpressApplication;
  let prisma: PrismaService;
  let base: string;
  let alice: string;
  let bob: string;
  const open: Device[] = [];

  const signUp = async (email: string) => {
    const res = await request(app.getHttpServer())
      .post('/api/v1/auth/register')
      .send({ email, password: 'correct-horse-battery', displayName: 'Tester' })
      .expect(201);
    return ([] as string[]).concat(res.headers['set-cookie'] ?? []).find((c) => c.startsWith('tb_access='))!.split(';')[0];
  };
  const connect = async (cookie: string, name: string, id = randomUUID(), headers: Record<string, string> = {}) => {
    const ws = new WebSocket(`${base}/api/v1/connect?device=${id}&name=${encodeURIComponent(name)}`, { headers: { cookie, ...headers } });
    const device = new Device(ws, id);
    await new Promise((resolve, reject) => {
      ws.once('open', resolve);
      ws.once('error', reject);
    });
    open.push(device);
    return device;
  };
  const rejected = (cookie: string | undefined, headers: Record<string, string> = {}, query = `device=${randomUUID()}`) =>
    new Promise<number>((resolve) => {
      const ws = new WebSocket(`${base}/api/v1/connect?${query}`, { headers: { ...(cookie ? { cookie } : {}), ...headers } });
      ws.once('unexpected-response', (_req, res) => resolve(res.statusCode ?? 0));
      ws.once('open', () => {
        ws.close();
        resolve(101);
      });
      ws.once('error', () => undefined);
    });
  const track = (title: string) => ({
    id: randomUUID(), title, artist: 'Artist', durationMs: 180_000, license: 'own', status: 'PUBLISHED',
    failureReason: null, mine: false, liked: false, plays: 0,
  });
  const playing = (queue: ReturnType<typeof track>[], positionMs = 5_000) => ({
    trackId: queue[0].id, positionMs, playing: true, repeat: 'off', index: 0, queue,
  });
  const names = (m: Msg) => (m.devices as { name: string }[]).map((d) => d.name).sort();

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideGuard(ThrottlerGuard)
      .useValue({ canActivate: () => true })
      .compile();
    app = moduleRef.createNestApplication<NestExpressApplication>();
    setup(app);
    await app.listen(0, '127.0.0.1');
    base = `ws://127.0.0.1:${(app.getHttpServer().address() as { port: number }).port}`;
    prisma = app.get(PrismaService);
    await prisma.user.deleteMany();
    alice = await signUp('alice@example.com');
    bob = await signUp('bob@example.com');
  });

  afterEach(async () => {
    for (const d of open.splice(0)) d.close();
    await new Promise((r) => setTimeout(r, 100));
  });

  afterAll(async () => {
    await prisma.user.deleteMany();
    await app.close();
  });

  it('refuses visitors, other sites and bad device names', async () => {
    expect(await rejected(undefined)).toBe(401);
    expect(await rejected('tb_access=not-a-token')).toBe(401);
    expect(await rejected(alice, { origin: 'https://evil.example' })).toBe(403);
    expect(await rejected(alice, {}, 'device=x')).toBe(400);
    expect(await rejected(alice, { origin: 'http://localhost:3100' })).toBe(101);
  });

  it('lists a user\'s devices as they come and go, and only to that user', async () => {
    const phone = await connect(alice, 'Phone');
    expect(names(await phone.next((m) => m.type === 'devices'))).toEqual(['Phone']);

    const laptop = await connect(alice, 'Laptop');
    expect(names(await phone.next((m) => m.type === 'devices' && m.devices.length === 2))).toEqual(['Laptop', 'Phone']);
    expect(names(await laptop.next((m) => m.type === 'devices' && m.devices.length === 2))).toEqual(['Laptop', 'Phone']);

    const stranger = await connect(bob, 'Bob phone');
    await stranger.next((m) => m.type === 'devices');
    expect(stranger.inbox.some((m) => m.type === 'devices' && names(m).includes('Phone'))).toBe(false);
    await phone.quiet((m) => m.type === 'devices' && names(m).includes('Bob phone'));

    laptop.close();
    expect(names(await phone.next((m) => m.type === 'devices' && m.devices.length === 1 && m.devices[0].name === 'Phone', 2))).toEqual(['Phone']);
  });

  it('shares what the playing device reports, and makes it the active one', async () => {
    const phone = await connect(alice, 'Phone');
    const laptop = await connect(alice, 'Laptop');
    const queue = [track('One'), track('Two')];

    phone.send({ type: 'state', state: playing(queue) });
    const shared = await laptop.next((m) => m.type === 'state' && m.from === phone.id && m.state?.playing);
    expect(shared.state).toMatchObject({ trackId: queue[0].id, positionMs: 5000, playing: true });
    const devices = await laptop.next((m) => m.type === 'devices' && m.activeId === phone.id);
    expect(devices.devices).toHaveLength(2);

    // A device that joins later is told what is playing, with the queue
    const tablet = await connect(alice, 'Tablet');
    const snapshot = await tablet.next((m) => m.type === 'state');
    expect(snapshot.from).toBe(phone.id);
    expect(snapshot.state.queue).toHaveLength(2);
  });

  it('stops the old player when another device starts playing', async () => {
    const phone = await connect(alice, 'Phone');
    const laptop = await connect(alice, 'Laptop');
    phone.send({ type: 'state', state: playing([track('One')]) });
    await laptop.next((m) => m.type === 'state');

    laptop.send({ type: 'state', state: playing([track('Two')]) });
    expect(await phone.next((m) => m.type === 'command' && m.cmd === 'pause')).toMatchObject({ from: laptop.id });
    await phone.next((m) => m.type === 'devices' && m.activeId === laptop.id);
  });

  it('delivers commands only to the device they are for', async () => {
    const phone = await connect(alice, 'Phone');
    const laptop = await connect(alice, 'Laptop');
    const tablet = await connect(alice, 'Tablet');
    const mark = tablet.inbox.length;

    laptop.send({ type: 'command', to: phone.id, cmd: 'seek', positionMs: 42_000 });
    expect(await phone.next((m) => m.type === 'command')).toMatchObject({ cmd: 'seek', positionMs: 42_000, from: laptop.id });
    await tablet.quiet((m) => m.type === 'command', mark);

    laptop.send({ type: 'command', to: randomUUID(), cmd: 'pause' });
    expect(await laptop.next((m) => m.type === 'error')).toMatchObject({ code: 'offline' });

    // Bob cannot reach Alice's devices, even knowing the ID
    const bobs = await connect(bob, 'Bob');
    bobs.send({ type: 'command', to: phone.id, cmd: 'pause' });
    expect(await bobs.next((m) => m.type === 'error')).toMatchObject({ code: 'offline' });
  });

  it('ignores a command that arrives twice or late', async () => {
    const phone = await connect(alice, 'Phone');
    const laptop = await connect(alice, 'Laptop');
    laptop.send({ type: 'command', to: phone.id, cmd: 'next' }, 10);
    await phone.next((m) => m.type === 'command' && m.cmd === 'next');

    const before = phone.inbox.length;
    laptop.send({ type: 'command', to: phone.id, cmd: 'next' }, 10); // repeat
    laptop.send({ type: 'command', to: phone.id, cmd: 'prev' }, 9); // older
    await phone.quiet((m) => m.type === 'command', before);

    laptop.send({ type: 'command', to: phone.id, cmd: 'prev' }, 11);
    expect(await phone.next((m) => m.type === 'command' && m.cmd === 'prev')).toBeTruthy();
  });

  it('moves playback to another device with the queue and position', async () => {
    const phone = await connect(alice, 'Phone');
    const laptop = await connect(alice, 'Laptop');
    const queue = [track('One'), track('Two')];
    phone.send({ type: 'state', state: playing(queue, 61_000) });
    await laptop.next((m) => m.type === 'state');

    laptop.send({ type: 'transfer', to: laptop.id });
    const take = await laptop.next((m) => m.type === 'take');
    expect(take.state).toMatchObject({ trackId: queue[0].id });
    // It was playing, so a moment has passed since it was reported
    expect(take.state.positionMs).toBeGreaterThanOrEqual(61_000);
    expect(take.state.positionMs).toBeLessThan(70_000);
    expect(take.state.queue).toHaveLength(2);
    await phone.next((m) => m.type === 'command' && m.cmd === 'pause');
    await phone.next((m) => m.type === 'devices' && m.activeId === laptop.id);
  });

  it('lets a device pick up where a closed one left off', async () => {
    const phone = await connect(alice, 'Phone');
    phone.send({ type: 'state', state: playing([track('One')], 90_000) });
    await phone.next((m) => m.type === 'devices' && m.activeId === phone.id);
    phone.close();

    const laptop = await connect(alice, 'Laptop');
    // The server marks the state as stopped once it has noticed the phone is gone
    const snapshot = await laptop.next((m) => m.type === 'state' && m.state && !m.state.playing);
    expect(snapshot.state).toMatchObject({ playing: false });
    expect(snapshot.state.positionMs).toBeGreaterThanOrEqual(90_000);
    expect(snapshot.state.positionMs).toBeLessThan(100_000);
    laptop.send({ type: 'transfer', to: laptop.id });
    const take = await laptop.next((m) => m.type === 'take');
    expect(take.state).toMatchObject({ playing: false });
    expect(take.state.positionMs).toBeGreaterThanOrEqual(90_000);
  });

  it('keeps a reloaded device registered once, and rejects malformed messages', async () => {
    const id = randomUUID();
    const first = await connect(alice, 'Phone', id);
    const second = await connect(alice, 'Phone', id);
    await second.next((m) => m.type === 'devices');
    first.close();
    await new Promise((r) => setTimeout(r, 300));
    const laptop = await connect(alice, 'Laptop');
    expect(names(await laptop.next((m) => m.type === 'devices' && m.devices.length === 2))).toEqual(['Laptop', 'Phone']);

    second.ws.send(JSON.stringify({ type: 'state', seq: 1, state: { nonsense: true } }));
    expect(await second.next((m) => m.type === 'error')).toMatchObject({ code: 'invalid' });
  });
});
