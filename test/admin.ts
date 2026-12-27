import type { NestExpressApplication } from '@nestjs/platform-express';
import { sql } from 'drizzle-orm';
import { generate } from 'otplib';
import request from 'supertest';
import { saveAdmin } from '../src/auth/admin-account.js';
import { DB, type Database } from '../src/database/database.module.js';

export const ORIGIN = 'http://localhost:5173';
export const ADMIN = { email: 'admin@example.test', password: 'kata-sandi-panjang' };

export async function resetDatabase(app: NestExpressApplication) {
  await app.get<Database>(DB).execute(sql`truncate audit_logs, entry_tag, tags, entries, projects, experiences, profile, media, sessions, login_attempts, users restart identity cascade`);
}

export async function seedAdmin(app: NestExpressApplication) {
  const { secret } = await saveAdmin(app.get<Database>(DB), { ...ADMIN, encryptionKey: process.env.TOTP_ENCRYPTION_KEY! });
  return secret;
}

export async function loginAsAdmin(app: NestExpressApplication) {
  const secret = await seedAdmin(app);
  const res = await request(app.getHttpServer()).post('/api/v1/auth/login').set('Origin', ORIGIN)
    .send({ ...ADMIN, code: await generate({ secret }) }).expect(200);
  return res.get('Set-Cookie')![0]!.split(';')[0]!;
}
