import { readFileSync } from 'node:fs';
import { and, eq, isNull } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';
import { loadEnv } from '../config/env.js';
import * as schema from '../database/schema.js';
import { readHevyCsv } from '../entries/hevy.js';

/** Memasukkan ekspor Hevy sebagai catatan gym berstatus privat. Aman diulang dengan berkas yang lebih baru. */
const path = process.argv[2];
if (!path) {
  console.error('Tulis alamat berkasnya, misalnya: pnpm hevy:import ~/Downloads/workouts.csv');
  process.exit(1);
}

const pool = new Pool({ connectionString: loadEnv().DATABASE_URL, max: 1 });
try {
  const workouts = readHevyCsv(readFileSync(path, 'utf8'));
  const added = await drizzle(pool, { schema }).transaction(async (tx) => {
    const { entries, categories, tags, entryTags } = schema;
    const [gym] = await tx.select({ id: categories.id }).from(categories).where(and(eq(categories.slug, 'gym'), isNull(categories.deletedAt)));
    if (!gym) throw new Error('Kategori dengan slug "gym" tidak ada. Buat dulu di admin, lalu ulangi.');
    // Catatan yang sudah dihapus ikut dihitung, supaya tidak muncul lagi saat impor berikutnya.
    const known = new Set((await tx.select({ slug: entries.slug }).from(entries)).map((row) => row.slug));
    const fresh = workouts.filter(({ slug }) => !known.has(slug) && known.add(slug));
    if (fresh.length === 0) return 0;
    await tx.insert(tags).values({ name: 'Hevy', slug: 'hevy' }).onConflictDoNothing();
    const [tag] = await tx.select({ id: tags.id }).from(tags).where(eq(tags.slug, 'hevy'));
    // Satu per satu, supaya nomor catatan mengikuti urutan tanggal.
    for (const { slug, title, date, excerpt, body } of fresh) {
      const [entry] = await tx.insert(entries).values({ slug, title: title.slice(0, 200), excerpt, bodyMd: body, categoryId: gym.id, status: 'privat', entryDate: date }).returning({ id: entries.id });
      await tx.insert(entryTags).values({ entryId: entry!.id, tagId: tag!.id });
    }
    return fresh.length;
  });
  console.log(`${added} catatan baru, ${workouts.length - added} sudah ada.`);
} catch (error) {
  // Galat database bisa memuat isi baris, jadi yang ditulis hanya pesan singkatnya.
  console.error(error instanceof Error && !('query' in error) ? error.message : 'Gagal menyimpan ke database.');
  process.exitCode = 1;
} finally {
  await pool.end();
}
