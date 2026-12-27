import { execFile } from 'node:child_process';
import { readdir } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { parseArgs, promisify } from 'node:util';
import { and, eq, isNull, sql } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';
import { loadEnv } from '../config/env.js';
import * as schema from '../database/schema.js';
import { codingDays, describeCoding, type Hourly, screenTime } from '../entries/coding.js';

/**
 * Membuat satu catatan Kode per hari dari riwayat git di laptop ini. Hanya waktu commit yang dibaca:
 * nama proyek dan pesan commit tidak ikut, karena sebagian repo milik kantor dan klien.
 */
const run = promisify(execFile);
const { values, positionals: folders } = parseArgs({
  allowPositionals: true,
  options: { since: { type: 'string' }, author: { type: 'string', multiple: true }, publish: { type: 'boolean', default: false } },
});
const { since, author = [], publish } = values;
if (!since || !/^\d{4}-\d\d-\d\d$/.test(since) || author.length === 0 || folders.length === 0) {
  console.error('Contoh: pnpm coding:import --since 2026-12-01 --author namaku [--publish] ~/projects ~/works');
  process.exit(1);
}

async function findRepos(folder: string, depth = 4): Promise<string[]> {
  const items = await readdir(folder, { withFileTypes: true }).catch(() => []);
  const own = items.some((item) => item.name === '.git') ? [folder] : [];
  if (depth === 0) return own;
  const inner = items.filter((item) => item.isDirectory() && !item.name.startsWith('.') && item.name !== 'node_modules');
  return [...own, ...(await Promise.all(inner.map((item) => findRepos(join(folder, item.name), depth - 1)))).flat()];
}

const pool = new Pool({ connectionString: loadEnv().DATABASE_URL, max: 1 });
try {
  // Folder yang tidak terbaca membuat jamnya kurang, dan angka lama yang benar akan tertimpa. Lebih baik berhenti.
  for (const folder of folders) {
    await readdir(resolve(folder)).catch(() => { throw new Error(`Folder ini tidak bisa dibaca: ${folder}`); });
  }
  const repos = (await Promise.all(folders.map((folder) => findRepos(resolve(folder))))).flat();
  const times: number[] = [];
  for (const repo of repos) {
    const { stdout } = await run('git', ['-C', repo, 'log', '--all', '--no-merges', '-i', '--format=%at', ...author.map((name) => `--author=${name}`)], { maxBuffer: 64 * 1024 * 1024 }).catch(() => ({ stdout: '' }));
    times.push(...stdout.split('\n').filter(Boolean).map(Number));
  }
  // pmset hanya ada di Mac. Tanpa itu, catatannya tetap dibuat tanpa jam layar.
  const log = await run('pmset', ['-g', 'log'], { maxBuffer: 256 * 1024 * 1024 }).then(({ stdout }) => stdout, () => '');
  const screen = screenTime(log);
  const days = codingDays(times, screen).filter(({ date }) => date >= since);
  // Hari tanpa commit tetap masuk grafik kalau layarnya menyala, tapi tidak dibuatkan catatan.
  const idle = Array.from({ length: 24 }, () => 0);
  const graph = new Map([...screen].filter(([date]) => date >= since).map(([date, hourly]) => [date, { coding: idle, screen: hourly as Hourly | null }]));
  for (const { date, coding, screen: shown } of days) graph.set(date, { coding, screen: shown });
  const count = await drizzle(pool, { schema }).transaction(async (tx) => {
    const { entries, categories } = schema;
    const [code] = await tx.select({ id: categories.id }).from(categories).where(and(eq(categories.slug, 'kode'), isNull(categories.deletedAt)));
    if (!code) throw new Error('Kategori dengan slug "kode" tidak ada. Buat dulu di admin, lalu ulangi.');
    const known = new Map((await tx.select({ slug: entries.slug, id: entries.id, updatedBy: entries.updatedBy, deletedAt: entries.deletedAt, excerpt: entries.excerpt }).from(entries)).map((row) => [row.slug, row]));
    const result = { added: 0, refreshed: 0 };
    for (const day of days) {
      const { slug, title, excerpt, body } = describeCoding(day);
      const old = known.get(slug);
      if (!old) {
        await tx.insert(entries).values({
          slug, title, excerpt, bodyMd: body, categoryId: code.id, entryDate: day.date,
          status: publish ? 'publik' : 'privat', publishedAt: publish ? new Date() : null,
        });
        result.added += 1;
      // Catatan yang pernah disimpan atau dihapus lewat admin tidak disentuh. Jam layar lama juga dijaga, karena Mac hanya mengingat sekitar seminggu.
      } else if (!old.updatedBy && !old.deletedAt && old.excerpt !== excerpt && !(day.screen === null && old.excerpt.includes('Layar'))) {
        await tx.update(entries).set({ excerpt }).where(eq(entries.id, old.id));
        result.refreshed += 1;
      }
    }
    const { dailyHours } = schema;
    if (graph.size > 0) {
      await tx.insert(dailyHours).values([...graph].map(([date, day]) => ({ date, ...day }))).onConflictDoUpdate({
        target: dailyHours.date,
        set: { coding: sql`excluded.coding`, screen: sql`coalesce(excluded.screen, ${dailyHours.screen})`, updatedAt: new Date() },
      });
    }
    return result;
  });
  console.log(`${repos.length} repo, ${days.length} hari: ${count.added} catatan baru, ${count.refreshed} diperbarui.`);
} catch (error) {
  // Galat database bisa memuat isi baris, jadi yang ditulis hanya pesan singkatnya.
  console.error(error instanceof Error && !('query' in error) ? error.message : 'Gagal menyimpan ke database.');
  process.exitCode = 1;
} finally {
  await pool.end();
}
