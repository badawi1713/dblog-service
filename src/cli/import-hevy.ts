import { readFileSync } from 'node:fs';
import { and, eq, isNull } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';
import { loadEnv } from '../config/env.js';
import * as schema from '../database/schema.js';
import { estimateCalories, readHevyCsv } from '../entries/hevy.js';

/** Memasukkan ekspor Hevy sebagai catatan gym berstatus privat. Aman diulang dengan berkas yang lebih baru. */
const path = process.argv[2];
if (!path) {
  console.error('Tulis alamat berkasnya, misalnya: pnpm hevy:import ~/Downloads/workouts.csv');
  process.exit(1);
}

const { DATABASE_URL, BODY_WEIGHT_KG } = loadEnv();
const caloriesOf = (minutes: number) => (BODY_WEIGHT_KG ? estimateCalories(minutes, BODY_WEIGHT_KG) : null);
const pool = new Pool({ connectionString: DATABASE_URL, max: 1 });
try {
  const workouts = readHevyCsv(readFileSync(path, 'utf8'));
  const added = await drizzle(pool, { schema }).transaction(async (tx) => {
    const { entries, categories, tags, entryTags } = schema;
    const [gym] = await tx.select({ id: categories.id }).from(categories).where(and(eq(categories.slug, 'gym'), isNull(categories.deletedAt)));
    if (!gym) throw new Error('Kategori dengan slug "gym" tidak ada. Buat dulu di admin, lalu ulangi.');
    // Catatan yang sudah dihapus ikut dihitung, supaya tidak muncul lagi saat impor berikutnya.
    const known = new Set((await tx.select({ slug: entries.slug }).from(entries)).map((row) => row.slug));
    const fresh = workouts.filter(({ slug }) => !known.has(slug) && known.add(slug));
    // Impor lama belum menyimpan jam dan kalori. Hanya yang kosong diisi, supaya angka yang diubah di admin tidak tertimpa.
    let timed = 0;
    let burned = 0;
    for (const { slug, time, minutes } of workouts) {
      const own = and(eq(entries.slug, slug), eq(entries.categoryId, gym.id), isNull(entries.deletedAt));
      const rows = await tx.update(entries).set({ entryTime: time })
        .where(and(own, isNull(entries.entryTime))).returning({ id: entries.id });
      timed += rows.length;
      const calories = caloriesOf(minutes);
      if (calories) burned += (await tx.update(entries).set({ calories }).where(and(own, isNull(entries.calories))).returning({ id: entries.id })).length;
    }
    if (fresh.length === 0) return { fresh: 0, timed, burned };
    await tx.insert(tags).values({ name: 'Hevy', slug: 'hevy' }).onConflictDoNothing();
    const [tag] = await tx.select({ id: tags.id }).from(tags).where(eq(tags.slug, 'hevy'));
    // Satu per satu, supaya nomor catatan mengikuti urutan tanggal.
    for (const { slug, title, date, time, minutes, excerpt, body } of fresh) {
      const [entry] = await tx.insert(entries).values({ slug, title: title.slice(0, 200), excerpt, bodyMd: body, categoryId: gym.id, status: 'privat', entryDate: date, entryTime: time, calories: caloriesOf(minutes) }).returning({ id: entries.id });
      await tx.insert(entryTags).values({ entryId: entry!.id, tagId: tag!.id });
    }
    return { fresh: fresh.length, timed, burned };
  });
  console.log(`${added.fresh} catatan baru, ${workouts.length - added.fresh} sudah ada, ${added.timed} dilengkapi jamnya, ${added.burned} dilengkapi kalorinya.`);
  if (!BODY_WEIGHT_KG) console.log('Kalori tidak dihitung, karena BODY_WEIGHT_KG di .env masih kosong.');
} catch (error) {
  // Galat database bisa memuat isi baris, jadi yang ditulis hanya pesan singkatnya.
  console.error(error instanceof Error && !('query' in error) ? error.message : 'Gagal menyimpan ke database.');
  process.exitCode = 1;
} finally {
  await pool.end();
}
