import { z } from 'zod';

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().positive().default(4000),
  DATABASE_URL: z.url(),
  WEB_ORIGIN: z.url(),
  TOTP_ENCRYPTION_KEY: z.string().regex(/^[0-9a-f]{64}$/i, 'harus 64 karakter hex'),
  /** Hanya dipakai impor Hevy untuk memperkirakan kalori. Tidak pernah dikirim ke website. */
  BODY_WEIGHT_KG: z.preprocess((value) => value || undefined, z.coerce.number().min(20).max(400).optional()),
  /** Database Umami, hanya untuk menghitung pengunjung. Tanpa keduanya, jumlahnya tidak ditampilkan. */
  UMAMI_DATABASE_URL: z.preprocess((value) => value || undefined, z.url().optional()),
  UMAMI_WEBSITE_ID: z.preprocess((value) => value || undefined, z.guid().optional()),
  /** Akun Gmail pengirim dengan sandi aplikasi, dan alamat admin. Tanpa ketiganya, tidak ada email yang dikirim. */
  MAIL_USER: z.preprocess((value) => value || undefined, z.email().optional()),
  MAIL_PASSWORD: z.preprocess((value) => value || undefined, z.string().optional()),
  NOTIFY_EMAIL: z.preprocess((value) => value || undefined, z.email().optional()),
  MEDIA_DIR: z.string().min(1).default('./storage/media'),
});

export type Env = z.infer<typeof envSchema>;
export const ENV = Symbol('ENV');

export function loadEnv(source: NodeJS.ProcessEnv = process.env): Env {
  const result = envSchema.safeParse(source);
  if (!result.success) {
    // Hanya nama variabel yang dicetak, supaya nilainya tidak masuk log.
    const names = result.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`);
    throw new Error(`Konfigurasi .env tidak sah:\n${names.join('\n')}`);
  }
  return result.data;
}
