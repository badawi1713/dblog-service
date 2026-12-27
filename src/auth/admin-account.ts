import { hash } from 'argon2';
import { and, eq, isNull, sql } from 'drizzle-orm';
import { generateSecret, generateURI } from 'otplib';
import type { Database } from '../database/database.module.js';
import { sessions, users } from '../database/schema.js';
import { encryptSecret } from './totp.crypto.js';

export const PASSWORD_MIN_LENGTH = 12;

/** Membuat admin, atau mengganti kata sandi dan 2FA kalau emailnya sudah ada. */
export async function saveAdmin(db: Database, input: { email: string; password: string; encryptionKey: string }) {
  if (input.password.length < PASSWORD_MIN_LENGTH) throw new Error(`Kata sandi minimal ${PASSWORD_MIN_LENGTH} karakter.`);
  const secret = generateSecret();
  const values = {
    email: input.email,
    passwordHash: await hash(input.password),
    totpSecret: encryptSecret(secret, input.encryptionKey),
    totpLastStep: 0,
  };
  await db.transaction(async (tx) => {
    const [updated] = await tx.update(users).set(values)
      .where(and(eq(sql`lower(${users.email})`, input.email.toLowerCase()), isNull(users.deletedAt)))
      .returning({ id: users.id });
    if (updated) await tx.delete(sessions).where(eq(sessions.userId, updated.id));
    else await tx.insert(users).values(values);
  });
  return { secret, uri: generateURI({ issuer: 'Jurnal Pribadi', label: input.email, secret }) };
}
