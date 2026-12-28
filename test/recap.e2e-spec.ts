import type { NestExpressApplication } from '@nestjs/platform-express';
import { sql } from 'drizzle-orm';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { DB, type Database } from '../src/database/database.module.js';
import { resetDatabase } from './admin.js';
import { createApp } from './create-app.js';

let app: NestExpressApplication;
let db: Database;
const get = (path: string) => request(app.getHttpServer()).get(`/api/v1${path}`);
const add = (slug: string, date: string, category: string, { status = 'publik', body = '', deleted = false, calories = null as number | null, cover = false } = {}) => db.execute(sql`
  with photo as (insert into media (path, mime, width, height) select ${slug}, 'image/webp', 100, 80 where ${cover} returning id)
  insert into entries (title, slug, category_id, entry_date, status, body_md, calories, deleted_at, cover_id)
  select ${slug}, ${slug}, id, ${date}::date, ${status}::entry_status, ${body}, ${calories}::int, case when ${deleted} then now() end, (select id from photo) from categories where slug = ${category}`);

beforeAll(async () => {
  app = await createApp();
  await resetDatabase(app);
  db = app.get<Database>(DB);
  await add('lama', '2024-03-05', 'gambar');
  await add('tahun-lalu', '2025-03-05', 'gambar', { body: 'Hujan seharian.' });
  await add('gym-1', '2026-03-05', 'gym', { calories: 200, cover: true, body: '- **Squat:** 3 set, 10 repetisi, 20 kg\n- **Dip (Assisted):** 2 set, 8 repetisi, bantuan 40 kg' });
  await add('gym-2', '2026-03-06', 'gym', { calories: 100, body: '- **Squat:** 2 set, 8 repetisi, 25 kg' });
  await add('gym-3', '2026-03-07', 'gym', { body: '- **Squat:** 2 set, 8 repetisi, 25 kg\n- **Dip (Assisted):** 2 set, 8 repetisi, bantuan 30 kg' });
  await add('harian-1', '2026-03-05', 'gambar', { cover: true });
  await add('gym-rahasia', '2026-03-08', 'gym', { status: 'privat', cover: true, body: '- **Squat:** 9 set, 9 repetisi, 999 kg' });
  await add('gym-dihapus', '2026-04-01', 'gym', { deleted: true, cover: true, body: '- **Squat:** 9 set, 9 repetisi, 999 kg' });
  await add('draft-lama', '2025-03-05', 'gambar', { status: 'draft' });
  await add('ngoding-2026-05-02', '2026-05-02', 'kode', { status: 'privat' });
  await add('hanya-privat', '2023-01-01', 'gambar', { status: 'privat' });
  await db.execute(sql`insert into daily_hours (date, coding) values
    ('2026-05-01', array_fill(1::smallint, array[24])), ('2026-05-02', array_fill(50::smallint, array[24])), ('2026-05-03', array_fill(2::smallint, array[24])), ('2025-12-31', array_fill(60::smallint, array[24]))`);
});
afterAll(() => app.close());

describe('rekap', () => {
  it('hanya menghitung catatan publik di tahun itu', async () => {
    const { data } = (await get('/recap/2026').expect(200)).body;
    expect(data).toMatchObject({ year: 2026, total: 4, streak: { days: 3, from: '2026-03-05', to: '2026-03-07' } });
    expect(data.categories.map((c: { slug: string; count: number }) => [c.slug, c.count])).toEqual([['gym', 3], ['gambar', 1]]);
    expect(data.days).toEqual([{ date: '2026-03-05', categories: ['gambar', 'gym'] }, { date: '2026-03-06', categories: ['gym'] }, { date: '2026-03-07', categories: ['gym'] }]);
    expect(data.gym).toEqual({ workouts: 3, sets: 11, calories: 300, favorite: { name: 'Squat', count: 3 } });
    // Satu foto per bulan, dari kategori yang paling jarang.
    expect(data.photos.map((p: { slug: string }) => p.slug)).toEqual(['harian-1']);
  });

  it('tidak menghitung jam ngoding dari hari yang catatannya disembunyikan', async () => {
    const { coding } = (await get('/recap/2026').expect(200)).body.data;
    expect(coding.minutes).toBe(24 * 3);
    expect(coding.by_hour).toEqual(Array.from({ length: 24 }, () => 3));
    expect(coding.busiest).toEqual({ date: '2026-05-03', minutes: 48 });
  });

  it('mengosongkan gym dan ngoding kalau tahun itu tidak punya', async () => {
    expect((await get('/recap/2024').expect(200)).body.data).toMatchObject({ total: 1, gym: null, coding: null, photos: [] });
  });

  it('menjawab 404 untuk tahun tanpa catatan publik, dan 422 untuk yang salah bentuk', async () => {
    expect((await get('/recap').expect(200)).body.data).toEqual([2026, 2025, 2024]);
    for (const year of ['2023', '2030']) await get(`/recap/${year}`).expect(404);
    for (const year of ['26', '1999', 'abc']) await get(`/recap/${year}`).expect(422);
  });
});

it('menyusun progres gym per gerakan tanpa catatan yang disembunyikan', async () => {
  const { data } = (await get('/gym-progress').expect(200)).body;
  expect(data.map((e: { name: string; sessions: unknown[] }) => [e.name, e.sessions.length])).toEqual([['Squat', 3], ['Dip (Assisted)', 2]]);
  // Rekor yang disamai tetap milik tanggal pertama, dan bantuan yang lebih kecil lebih baik.
  expect(data[0].best).toEqual({ date: '2026-03-06', slug: 'gym-2', sets: 2, weight: 25, reps: 8 });
  expect(data[1].best).toMatchObject({ date: '2026-03-07', weight: 30 });
});

it('memberi catatan sebelum dan sesudahnya di kategori yang sama', async () => {
  const beside = async (slug: string) => { const { older, newer } = (await get(`/entries/${slug}/neighbors`).expect(200)).body.data; return [older?.slug ?? null, newer?.slug ?? null]; };
  expect(await beside('lama')).toEqual([null, 'tahun-lalu']);
  expect(await beside('tahun-lalu')).toEqual(['lama', 'harian-1']);
  expect(await beside('gym-1')).toEqual([null, 'gym-2']);
  expect(await beside('gym-3')).toEqual(['gym-2', null]);
  // Catatan yang tidak publik tidak membocorkan tetangganya.
  expect(await beside('gym-rahasia')).toEqual([null, null]);
});

it('mengirim catatan di tanggal yang sama dari tahun sebelumnya', async () => {
  const { data } = (await get('/on-this-day?date=2026-03-05').expect(200)).body;
  expect(data.map((e: { slug: string }) => e.slug)).toEqual(['tahun-lalu', 'lama']);
  expect(data[0].preview).toBe('Hujan seharian.');
  expect(data[0].created_by ?? null).toBeNull();
  expect((await get('/on-this-day?date=2026-07-01').expect(200)).body.data).toEqual([]);
  await get('/on-this-day?date=2026-02-30').expect(422);
});
