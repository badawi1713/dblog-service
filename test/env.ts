import { tmpdir } from 'node:os';
import { join } from 'node:path';

export const ADMIN_URL = 'postgres://jurnal:jurnal_dev@127.0.0.1:5439/jurnal';
export const TEST_URL = 'postgres://jurnal:jurnal_dev@127.0.0.1:5439/jurnal_test';

Object.assign(process.env, {
  NODE_ENV: 'test',
  DATABASE_URL: TEST_URL,
  WEB_ORIGIN: 'http://localhost:5173',
  TOTP_ENCRYPTION_KEY: 'ab'.repeat(32),
  MEDIA_DIR: join(tmpdir(), 'jurnal-test-media'),
});
