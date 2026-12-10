import 'reflect-metadata';
import { Test } from '@nestjs/testing';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { ThrottlerGuard } from '@nestjs/throttler';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { env } from '../src/env';
import { createMediaToken, MEDIA_TTL_SECONDS } from '../src/playback/media-token';
import { PrismaService } from '../src/prisma.service';
import { setup } from '../src/setup';
import { StorageService } from '../src/storage/storage.service';
import { TranscodeQueue } from '../src/transcode/queue';
import { TranscodeService } from '../src/transcode/transcode.service';

jest.setTimeout(60_000);

describe('upload, transcode and stream', () => {
  let app: NestExpressApplication;
  let prisma: PrismaService;
  let transcode: TranscodeService;
  let owner: string;
  let other: string;
  const queued: string[] = [];
  const dir = mkdtempSync(join(tmpdir(), 'tunebox-test-'));
  const tone = join(dir, 'tone.mp3');
  const http = () => request(app.getHttpServer());

  const signUp = async (email: string) => {
    const res = await http()
      .post('/api/v1/auth/register')
      .send({ email, password: 'correct-horse-battery', displayName: 'Tester' })
      .expect(201);
    return ([] as string[]).concat(res.headers['set-cookie'] ?? []).find((c) => c.startsWith('tb_access='))!;
  };

  const upload = (file: string, cookie = owner) =>
    http()
      .post('/api/v1/tracks')
      .set('Cookie', cookie)
      .field('title', 'Test tone')
      .field('artist', 'The Sine Waves')
      .field('license', 'own')
      .attach('file', file);

  beforeAll(async () => {
    // 14 seconds gives three HLS segments
    execFileSync('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', 'sine=frequency=440:duration=14', tone]);

    const moduleRef = await Test.createTestingModule({ imports: [AppModule], providers: [TranscodeService] })
      .overrideGuard(ThrottlerGuard)
      .useValue({ canActivate: () => true })
      .overrideProvider(TranscodeQueue)
      .useValue({ add: async (id: string) => void queued.push(id) })
      .compile();
    app = moduleRef.createNestApplication<NestExpressApplication>();
    setup(app);
    await app.init();
    prisma = app.get(PrismaService);
    transcode = moduleRef.get(TranscodeService);

    await prisma.user.deleteMany();
    owner = await signUp('owner@example.com');
    other = await signUp('other@example.com');
  });

  afterAll(async () => {
    const storage = app.get(StorageService);
    await storage.deletePrefix('tracks/');
    await storage.deletePrefix('uploads/');
    await app.close();
    rmSync(dir, { recursive: true, force: true });
  });

  it('takes an upload through to a playable HLS stream', async () => {
    const created = await upload(tone).expect(201);
    const { id } = created.body.track;
    expect(created.body.track).toMatchObject({ status: 'PROCESSING', artist: 'The Sine Waves', mine: true });
    expect(queued).toContain(id);

    // Not visible or playable to others until published
    expect((await http().get('/api/v1/tracks').set('Cookie', other)).body.tracks).toEqual([]);
    await http().post('/api/v1/playback/sessions').set('Cookie', owner).send({ trackId: id }).expect(404);

    await transcode.process(id);

    const listed = (await http().get('/api/v1/tracks').set('Cookie', other)).body.tracks;
    expect(listed).toMatchObject([{ id, status: 'PUBLISHED', mine: false }]);
    expect(listed[0].durationMs).toBeGreaterThan(13_000);
    expect(await prisma.outboxEvent.count({ where: { aggregateId: id } })).toBe(1);

    const grant = await http().post('/api/v1/playback/sessions').set('Cookie', other).send({ trackId: id }).expect(201);
    const base = grant.body.manifestUrl.replace('master.m3u8', '');

    // The signed URL alone is enough: no cookie, as with a CDN
    const master = await http().get(grant.body.manifestUrl).expect(200);
    expect(master.headers['content-type']).toContain('mpegurl');
    expect(master.text).toContain('96/index.m3u8');

    const variant = await http().get(`${base}96/index.m3u8`).expect(200);
    const segments = variant.text.split('\n').filter((l) => l.endsWith('.m4s'));
    expect(segments.length).toBe(3);
    await http().get(`${base}96/init.mp4`).expect(200);
    const segment = await http().get(`${base}96/${segments[2]}`).expect(200);
    expect(segment.headers['content-type']).toBe('audio/mp4');
    expect(Number(segment.headers['content-length'])).toBeGreaterThan(1000);
  });

  it('refuses tampered, expired, borrowed or out-of-scope links', async () => {
    const track = await prisma.track.findFirstOrThrow({ where: { status: 'PUBLISHED' } });
    const get = (id: string, token: string, file = 'master.m3u8') => http().get(`/api/v1/media/${id}/${token}/${file}`);
    const { token } = createMediaToken(track.id);

    await get(track.id, `${token}x`).expect(403);
    await get(track.id, createMediaToken(track.id, Date.now() - (MEDIA_TTL_SECONDS + 5) * 1000).token).expect(403);
    await get('0192f000-0000-7000-8000-000000000000', token).expect(403);
    await get(track.id, token, '..%2F..%2Fuploads').expect(404);
    await get(track.id, token, 'source').expect(404);
  });

  it('rejects files that are not audio, including a disguised playlist', async () => {
    const playlist = join(dir, 'song.mp3');
    writeFileSync(playlist, '#EXTM3U\n#EXTINF:10,\n/etc/hosts\n#EXT-X-ENDLIST\n');
    const res = await upload(playlist).expect(400);
    expect(res.body.error.code).toBe('unsupported_file');
  });

  it('marks a broken audio file as failed with a reason', async () => {
    const broken = join(dir, 'broken.mp3');
    writeFileSync(broken, Buffer.concat([Buffer.from('ID3'), Buffer.alloc(2000, 7)]));
    const { id } = (await upload(broken).expect(201)).body.track;
    await transcode.process(id);
    const track = await prisma.track.findUniqueOrThrow({ where: { id } });
    expect(track).toMatchObject({ status: 'FAILED', failureReason: expect.any(String) });
  });

  it('limits uploading to the configured accounts', async () => {
    env.UPLOADER_EMAILS.push('owner@example.com');
    try {
      await upload(tone, other).expect(403);
      expect((await http().get('/api/v1/tracks').set('Cookie', other)).body.canUpload).toBe(false);
    } finally {
      env.UPLOADER_EMAILS.length = 0;
    }
  });

  it('lets only the uploader delete a track', async () => {
    const track = await prisma.track.findFirstOrThrow({ where: { status: 'PUBLISHED' } });
    const { token } = createMediaToken(track.id);
    await http().delete(`/api/v1/tracks/${track.id}`).set('Cookie', other).expect(404);
    await http().delete(`/api/v1/tracks/${track.id}`).set('Cookie', owner).expect(204);
    await http().get(`/api/v1/media/${track.id}/${token}/master.m3u8`).expect(404);
  });
});
