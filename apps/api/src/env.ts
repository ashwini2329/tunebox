import { resolve } from 'node:path';
import { config } from 'dotenv';
import { z } from 'zod';

config({ path: resolve(__dirname, '../../../.env'), quiet: true });

const schema = z.object({
  DATABASE_URL: z.string().min(1),
  JWT_SECRET: z
    .string()
    .min(32, 'must be at least 32 characters')
    .refine((v) => !v.startsWith('replace-with'), 'still has the example value'),
  API_PORT: z.coerce.number().int().default(4100),
  REDIS_URL: z.string().default('redis://localhost:6390'),
  S3_ENDPOINT: z.string().default('http://localhost:9100'),
  S3_ACCESS_KEY: z.string().default('tunebox'),
  S3_SECRET_KEY: z.string().default('tunebox_local'),
  S3_BUCKET: z.string().default('tunebox'),
  UPLOADER_EMAILS: z
    .string()
    .default('')
    .transform((v) => v.split(',').map((e) => e.trim().toLowerCase()).filter(Boolean)),
  // Sites allowed to open the device WebSocket (browsers send the page's origin)
  WEB_ORIGINS: z
    .string()
    .default('http://localhost:3100,http://127.0.0.1:3100')
    .transform((v) => v.split(',').map((o) => o.trim()).filter(Boolean)),
  COOKIE_SECURE: z.enum(['true', 'false']).default('false').transform((v) => v === 'true'),
});

export const env = schema.parse(process.env);
