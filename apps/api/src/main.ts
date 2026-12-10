import 'reflect-metadata';
import { env } from './env';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { AppModule } from './app.module';
import { setup } from './setup';

async function main() {
  const app = await NestFactory.create<NestExpressApplication>(AppModule, {
    // Otherwise idle keep-alive connections from the web proxy delay shutdown
    forceCloseConnections: true,
  });
  setup(app);
  await app.listen(env.API_PORT, '127.0.0.1');
}

void main();
