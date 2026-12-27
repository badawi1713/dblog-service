import { createInterface } from 'node:readline/promises';
import { Writable } from 'node:stream';
import { drizzle } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';
import { z } from 'zod';
import { saveAdmin } from '../auth/admin-account.js';
import { loadEnv } from '../config/env.js';
import * as schema from '../database/schema.js';

if (!process.stdin.isTTY) {
  console.error('Jalankan perintah ini langsung di terminal, tanpa pipe dan tanpa opsi -T.');
  process.exit(1);
}

// Kata sandi diketik di terminal, bukan lewat argumen, supaya tidak tersimpan di riwayat shell.
let muted = false;
const output = new Writable({
  write(chunk, _encoding, done) {
    if (!muted) process.stdout.write(chunk);
    done();
  },
});
const env = loadEnv();
const rl = createInterface({ input: process.stdin, output, terminal: true });
const email = z.email().parse((await rl.question('Email admin: ')).trim());
process.stdout.write('Kata sandi (tidak terlihat saat diketik): ');
muted = true;
const password = await rl.question('');
muted = false;
rl.close();
process.stdout.write('\n');

const pool = new Pool({ connectionString: env.DATABASE_URL, max: 1 });
try {
  const { secret, uri } = await saveAdmin(drizzle(pool, { schema }), { email, password, encryptionKey: env.TOTP_ENCRYPTION_KEY });
  console.log(`\nAdmin tersimpan. Masukkan kunci ini ke aplikasi authenticator, hanya tampil sekali:\n${secret}\n\n${uri}`);
} finally {
  await pool.end();
}
