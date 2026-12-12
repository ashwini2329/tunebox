import { Injectable, Logger, OnApplicationBootstrap, OnModuleDestroy } from '@nestjs/common';
import { HttpAdapterHost } from '@nestjs/core';
import { JwtService } from '@nestjs/jwt';
import type { IncomingMessage } from 'node:http';
import type { Duplex } from 'node:stream';
import { WebSocket, WebSocketServer } from 'ws';
import { ACCESS_COOKIE } from '../auth/cookies';
import { env } from '../env';
import { deviceParams } from './devices.schemas';
import { DevicesService } from './devices.service';

export const CONNECT_PATH = '/api/v1/connect';
const MAX_MESSAGES_PER_SECOND = 40;

const cookieOf = (header: string | undefined, name: string) =>
  header
    ?.split(';')
    .map((part) => part.trim().split('='))
    .find(([k]) => k === name)?.[1];

function refuse(socket: Duplex, status: string) {
  socket.write(`HTTP/1.1 ${status}\r\nConnection: close\r\n\r\n`);
  socket.destroy();
}

/** Turns WebSocket connections on /connect into registered devices. */
@Injectable()
export class DevicesGateway implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly log = new Logger(DevicesGateway.name);
  private readonly wss = new WebSocketServer({ noServer: true, maxPayload: 512 * 1024 });
  private heartbeat?: NodeJS.Timeout;

  constructor(
    private readonly adapter: HttpAdapterHost,
    private readonly jwt: JwtService,
    private readonly devices: DevicesService,
  ) {}

  onApplicationBootstrap() {
    this.adapter.httpAdapter.getHttpServer().on('upgrade', (req: IncomingMessage, socket: Duplex, head: Buffer) => {
      void this.upgrade(req, socket, head);
    });
    // Drop connections that stopped answering (a closed laptop does not say goodbye)
    this.heartbeat = setInterval(() => {
      for (const ws of this.wss.clients as Set<WebSocket & { alive?: boolean }>) {
        if (ws.alive === false) ws.terminate();
        else {
          ws.alive = false;
          ws.ping();
        }
      }
    }, 20_000);
    this.heartbeat.unref();
  }

  private async upgrade(req: IncomingMessage, socket: Duplex, head: Buffer) {
    const url = new URL(req.url ?? '/', 'http://localhost');
    if (url.pathname !== CONNECT_PATH) return refuse(socket, '404 Not Found');

    // Browsers send the page's origin, and a page on another site must not be able to listen in
    const origin = req.headers.origin;
    if (origin && !env.WEB_ORIGINS.includes(origin)) return refuse(socket, '403 Forbidden');

    let userId: string;
    try {
      const token = cookieOf(req.headers.cookie, ACCESS_COOKIE);
      userId = (await this.jwt.verifyAsync<{ sub: string }>(token ?? '')).sub;
    } catch {
      return refuse(socket, '401 Unauthorized');
    }
    const params = deviceParams.safeParse({ device: url.searchParams.get('device'), name: url.searchParams.get('name') ?? undefined });
    if (!params.success) return refuse(socket, '400 Bad Request');
    const device = { id: params.data.device, name: params.data.name };

    this.wss.handleUpgrade(req, socket, head, (ws) => void this.accept(ws, userId, device));
  }

  private async accept(ws: WebSocket & { alive?: boolean }, userId: string, device: { id: string; name: string }) {
    ws.alive = true;
    ws.on('pong', () => (ws.alive = true));
    const send = (message: unknown) => ws.readyState === WebSocket.OPEN && ws.send(JSON.stringify(message));

    let disconnect: (() => Promise<void>) | undefined;
    let closed = false;
    ws.on('close', () => {
      closed = true;
      void disconnect?.().catch((e: Error) => this.log.warn(e.message));
    });

    let windowStart = Date.now();
    let count = 0;
    ws.on('message', (data) => {
      if (Date.now() - windowStart > 1000) [windowStart, count] = [Date.now(), 0];
      if (++count > MAX_MESSAGES_PER_SECOND) return ws.close(1008, 'Too many messages');
      let raw: unknown;
      try {
        raw = JSON.parse(data.toString());
      } catch {
        return ws.close(1003, 'Invalid message');
      }
      this.devices
        .handle(userId, device, raw)
        .then((ok) => ok || send({ type: 'error', code: 'invalid' }))
        .catch((e: Error) => this.log.warn(`Message from ${device.id} failed: ${e.message}`));
    });

    try {
      disconnect = await this.devices.connect(userId, device, (message) => {
        send(message);
      });
      // The same device connected again: close the older socket
      if (closed) await disconnect();
    } catch (e) {
      this.log.error(`Could not register ${device.id}: ${(e as Error).message}`);
      ws.close(1011, 'Server error');
    }
  }

  onModuleDestroy() {
    clearInterval(this.heartbeat);
    for (const ws of this.wss.clients) ws.close(1001, 'Server shutting down');
  }
}
