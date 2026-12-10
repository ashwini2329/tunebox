import { execSync } from 'node:child_process';
import { config } from 'dotenv';

config({ path: new URL('../../../.env', import.meta.url).pathname, quiet: true });

const url = new URL(process.env.TEST_DATABASE_URL ?? process.env.DATABASE_URL);
if (!url.pathname.endsWith('_test')) url.pathname += '_test';

const env = {
  ...process.env,
  DATABASE_URL: url.toString(),
  JWT_SECRET: 'test-only-secret-that-is-long-enough-123456',
  NODE_ENV: 'test',
  S3_BUCKET: 'tunebox-test',
  UPLOADER_EMAILS: '',
};
const run = (cmd) => execSync(cmd, { stdio: 'inherit', env });

run('prisma migrate deploy');
run('jest --runInBand');
