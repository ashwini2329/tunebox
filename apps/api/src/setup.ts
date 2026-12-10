import type { NestExpressApplication } from '@nestjs/platform-express';
import cookieParser from 'cookie-parser';
import { ErrorFilter } from './common/errors';

/** Shared by the server and the tests so both run the same pipeline. */
export function setup(app: NestExpressApplication) {
  app.setGlobalPrefix('api/v1');
  // The web server proxies to us from the same machine; read the real client IP from it
  app.set('trust proxy', 'loopback');
  app.use(cookieParser());
  app.useGlobalFilters(new ErrorFilter());
  app.enableShutdownHooks();
}
