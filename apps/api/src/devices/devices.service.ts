import { Injectable, Logger, OnModuleDestroy } from '@nestjs/common';
import Redis from 'ioredis';
import { env } from '../env';
import { ClientMessage, DeviceState, messageSchema } from './devices.schemas';

/** Where a message for one device goes: a WebSocket in production, a function in tests. */
export type Sink = (message: unknown) => void;
type Device = { id: string; name: string };
type Bus = { userId: string; to?: string; except?: string; message: unknown };

const CHANNEL = 'tunebox:devices';
// A device that has not been heard from for this long no longer counts as online
const STALE_MS = 60_000;
const STATE_TTL_SECONDS = 7 * 24 * 3600;

// Accepts a sequence number only if it is newer than the last one from that device
const ACCEPT = `
local last = tonumber(redis.call('HGET', KEYS[1], ARGV[1]) or '-1')
if tonumber(ARGV[2]) <= last then return 0 end
redis.call('HSET', KEYS[1], ARGV[1], ARGV[2])
redis.call('EXPIRE', KEYS[1], 86400)
return 1`;

const key = {
  presence: (user: string) => `dev:presence:${user}`,
  active: (user: string) => `dev:active:${user}`,
  state: (user: string) => `dev:state:${user}`,
  seq: (user: string) => `dev:seq:${user}`,
};

/**
 * Which of a user's devices are online, which one is playing, and how they control each other.
 * State lives in Redis and messages travel over pub/sub, so any API instance can serve any device.
 */
@Injectable()
export class DevicesService implements OnModuleDestroy {
  private readonly log = new Logger(DevicesService.name);
  private readonly redis = new Redis(env.REDIS_URL);
  private readonly sub = new Redis(env.REDIS_URL);
  // Sockets connected to this instance: user -> device -> sink
  private readonly local = new Map<string, Map<string, Sink>>();
  private subscribed?: Promise<unknown>;

  private listen() {
    this.subscribed ??= this.sub.subscribe(CHANNEL).then(() =>
      this.sub.on('message', (_channel, raw) => this.deliver(JSON.parse(raw) as Bus)),
    );
    return this.subscribed;
  }

  private deliver({ userId, to, except, message }: Bus) {
    for (const [id, sink] of this.local.get(userId) ?? []) {
      if ((to && id !== to) || id === except) continue;
      try {
        sink(message);
      } catch (error) {
        this.log.warn(`Could not deliver to ${id}: ${(error as Error).message}`);
      }
    }
  }

  private publish(bus: Bus) {
    return this.redis.publish(CHANNEL, JSON.stringify(bus));
  }

  /** Devices that are online now, and which one is playing. */
  async devices(userId: string) {
    const raw = await this.redis.hgetall(key.presence(userId));
    const now = Date.now();
    const devices: (Device & { seen: number })[] = [];
    for (const [id, value] of Object.entries(raw)) {
      const entry = JSON.parse(value) as { name: string; seen: number };
      if (now - entry.seen > STALE_MS) void this.redis.hdel(key.presence(userId), id);
      else devices.push({ id, name: entry.name, seen: entry.seen });
    }
    const active = await this.redis.get(key.active(userId));
    return { devices: devices.map(({ id, name }) => ({ id, name })), activeId: devices.some((d) => d.id === active) ? active : null };
  }

  async state(userId: string): Promise<DeviceState | null> {
    const raw = await this.redis.get(key.state(userId));
    return raw ? (JSON.parse(raw) as DeviceState) : null;
  }

  private async announce(userId: string) {
    await this.publish({ userId, message: { type: 'devices', ...(await this.devices(userId)) } });
  }

  private async touch(userId: string, device: Device) {
    await this.redis.hset(key.presence(userId), device.id, JSON.stringify({ name: device.name, seen: Date.now() }));
    await this.redis.expire(key.presence(userId), 3600);
  }

  /** Registers a connected device. Call the returned function when it disconnects. */
  async connect(userId: string, device: Device, sink: Sink) {
    await this.listen();
    const sinks = this.local.get(userId) ?? new Map<string, Sink>();
    sinks.set(device.id, sink);
    this.local.set(userId, sinks);
    await this.touch(userId, device);
    // The newcomer learns what is playing; everyone learns about the newcomer
    sink({ type: 'state', from: (await this.redis.get(key.active(userId))) ?? null, state: await this.state(userId) });
    await this.announce(userId);

    return async () => {
      // A reload reconnects before the old socket is gone: do not remove the new one
      if (sinks.get(device.id) !== sink) return;
      sinks.delete(device.id);
      if (!sinks.size) this.local.delete(userId);
      await this.redis.hdel(key.presence(userId), device.id);
      if ((await this.redis.get(key.active(userId))) === device.id) {
        await this.redis.del(key.active(userId));
        const last = await this.state(userId);
        if (last) {
          // Nobody is playing it now, but it can be picked up where it stopped
          // Freeze the position where it would be now
          const frozen = { ...last, playing: false, positionMs: last.positionMs + (last.playing ? Date.now() - last.at : 0), at: Date.now() };
          await this.redis.set(key.state(userId), JSON.stringify(frozen), 'EX', STATE_TTL_SECONDS);
          await this.publish({ userId, message: { type: 'state', from: null, state: frozen } });
        }
      }
      await this.announce(userId);
    };
  }

  /** Handles one message from a device. Returns false if it was not valid. */
  async handle(userId: string, device: Device, raw: unknown): Promise<boolean> {
    const parsed = messageSchema.safeParse(raw);
    if (!parsed.success) return false;
    const message: ClientMessage = parsed.data;
    await this.touch(userId, device);
    if (message.type === 'ping') return true;

    // Late or repeated messages are ignored
    const fresh = await this.redis.eval(ACCEPT, 1, key.seq(userId), device.id, String(message.seq));
    if (fresh !== 1) return true;

    if (message.type === 'state') await this.report(userId, device, message.state);
    else if (message.type === 'command') await this.command(userId, device, message);
    else await this.transfer(userId, device, message.to);
    return true;
  }

  private async report(userId: string, device: Device, incoming: Extract<ClientMessage, { type: 'state' }>['state']) {
    const active = await this.redis.get(key.active(userId));
    // An idle device that is not the player has nothing to say
    if (active && active !== device.id && !incoming.playing) return;
    const previous = await this.state(userId);
    const stored: DeviceState = { ...incoming, queue: incoming.queue ?? previous?.queue ?? [], at: Date.now() };
    await this.redis.set(key.state(userId), JSON.stringify(stored), 'EX', STATE_TTL_SECONDS);

    if (active !== device.id) {
      await this.redis.set(key.active(userId), device.id, 'EX', STATE_TTL_SECONDS);
      // Starting music here stops it wherever else it was playing
      if (active) await this.publish({ userId, to: active, message: { type: 'command', cmd: 'pause', from: device.id } });
      await this.announce(userId);
    }
    await this.publish({ userId, except: device.id, message: { type: 'state', from: device.id, state: incoming } });
  }

  private async command(userId: string, from: Device, msg: Extract<ClientMessage, { type: 'command' }>) {
    if (!(await this.isOnline(userId, msg.to))) {
      return this.publish({ userId, to: from.id, message: { type: 'error', code: 'offline', device: msg.to } });
    }
    await this.publish({
      userId,
      to: msg.to,
      message: { type: 'command', cmd: msg.cmd, positionMs: msg.positionMs, from: from.id },
    });
  }

  private async transfer(userId: string, from: Device, to: string) {
    if (!(await this.isOnline(userId, to))) {
      return this.publish({ userId, to: from.id, message: { type: 'error', code: 'offline', device: to } });
    }
    const previous = await this.redis.get(key.active(userId));
    const state = await this.state(userId);
    await this.redis.set(key.active(userId), to, 'EX', STATE_TTL_SECONDS);
    if (previous && previous !== to) {
      await this.publish({ userId, to: previous, message: { type: 'command', cmd: 'pause', from: from.id } });
    }
    // A playing track has moved on since it was last reported
    const position = state ? state.positionMs + (state.playing ? Date.now() - state.at : 0) : 0;
    await this.publish({ userId, to, message: { type: 'take', from: from.id, state: state && { ...state, positionMs: position } } });
    await this.announce(userId);
  }

  private async isOnline(userId: string, deviceId: string) {
    return (await this.devices(userId)).devices.some((d) => d.id === deviceId);
  }

  async onModuleDestroy() {
    this.local.clear();
    await Promise.allSettled([this.redis.quit(), this.sub.quit()]);
  }
}
