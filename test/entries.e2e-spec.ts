import type { NestExpressApplication } from '@nestjs/platform-express';
import { sql } from 'drizzle-orm';
import sharp from 'sharp';
import request from 'supertest';
import { DB, type Database } from '../src/database/database.module.js';
import { loginAsAdmin, ORIGIN, resetDatabase } from './admin.js';
import { createApp } from './create-app.js';

describe('entries', () => {
  let app: NestExpressApplication;
  let cookie: string;

  beforeEach(async () => {
    app = await createApp();
    await resetDatabase(app);
    cookie = await loginAsAdmin(app);
  });
  afterEach(() => app.close());

  const api = (method: 'get' | 'post' | 'patch' | 'delete', path: string) =>
    request(app.getHttpServer())[method](`/api/v1${path}`);
  const admin = (method: 'get' | 'post' | 'patch' | 'delete', path: string) =>
    api(method, `/admin/entries${path}`).set('Cookie', cookie).set('Origin', ORIGIN);
  const create = async (body: object = {}) => {
    const res = await admin('post', '').send({ title: 'Leg day', category: 'gym', entry_date: '2026-12-27', ...body }).expect(201);
    return res.body.data;
  };
  const publicSlugs = async (query = '') => (await api('get', `/entries${query}`).expect(200)).body.data.map((e: { slug: string }) => e.slug);

  it('membuat catatan sebagai privat kalau status tidak disebut', async () => {
    expect(await create()).toMatchObject({ status: 'privat', number: null, published_at: null, slug: 'leg-day' });
  });

  it('membuat gambar pratinjau link hanya untuk catatan publik', async () => {
    const { id, slug, updated_at } = await create({ status: 'publik', title: 'Kopi & <b>roti</b> ☕️', excerpt: 'Pagi yang pelan.' });
    const res = await api('get', `/entries/${slug}/card`).expect(200).expect('Content-Type', 'image/jpeg');
    expect(res.headers['cache-control']).toBe('public, max-age=3600');
    expect(await sharp(res.body).metadata()).toMatchObject({ format: 'jpeg', width: 1200, height: 630 });
    await admin('patch', `/${id}`).send({ status: 'privat', updated_at }).expect(200);
    await api('get', `/entries/${slug}/card`).expect(404);
  });

  it('mengirim pratinjau isi di daftar, tanpa isi lengkapnya', async () => {
    await create({ status: 'publik', body_md: 'Hari ini **capek** banget.' });
    const [entry] = (await api('get', '/entries').expect(200)).body.data;
    expect(entry.preview).toBe('Hari ini capek banget.');
    expect(entry).not.toHaveProperty('body_md');
    expect(entry).not.toHaveProperty('body_start');
  });

  it.each(['draft', 'privat'])('menyembunyikan catatan %s dari semua jalur publik', async (status) => {
    await create({ title: 'Rahasia berat badan', status, tags: ['rahasia'] });
    await api('get', '/entries/rahasia-berat-badan').expect(404);
    expect(await publicSlugs()).toEqual([]);
    expect(await publicSlugs('?search=rahasia')).toEqual([]);
    expect(await publicSlugs('?tag=rahasia')).toEqual([]);
    expect((await api('get', '/tags')).body.data).toEqual([]);
    expect((await api('get', '/archive-months')).body.data).toEqual([]);
  });

  it('langsung menarik catatan dari publik saat status diubah ke privat', async () => {
    const entry = await create({ status: 'publik', tags: ['kaki'] });
    await api('get', '/entries/leg-day').expect(200);
    await admin('patch', `/${entry.id}`).send({ status: 'privat', updated_at: entry.updated_at }).expect(200);
    await api('get', '/entries/leg-day').expect(404);
    expect(await publicSlugs()).toEqual([]);
    expect((await api('get', '/tags')).body.data).toEqual([]);
  });

  it('menolak semua endpoint admin tanpa sesi', async () => {
    const id = '0190c3e2-7b1a-7c4e-9a51-3f2d8e6b1a00';
    for (const [method, path] of [['get', ''], ['get', `/${id}`], ['post', ''], ['patch', `/${id}`], ['delete', `/${id}`]] as const) {
      await api(method, `/admin/entries${path}`).set('Origin', ORIGIN).expect(401);
    }
  });

  it('memberi nomor urut dari tanggal terlama, tanpa menghitung catatan yang tidak publik', async () => {
    const add = (title: string, entry_date: string, status = 'publik') => create({ title, entry_date, status });
    const numbers = async (query = '') => (await api('get', `/entries${query}`).expect(200)).body.data.map((e: { title: string; number: number }) => [e.title, e.number]);
    await add('Baru', '2026-12-20');
    await add('Rahasia', '2026-12-01', 'privat');
    const old = await add('Lama', '2026-03-01');
    await add('Baru kedua', '2026-12-20');
    expect(await numbers()).toEqual([['Baru kedua', 3], ['Baru', 2], ['Lama', 1]]);
    // Filter tidak mengubah nomor, dan halaman catatannya memakai nomor yang sama.
    expect(await numbers('?month=2026-12')).toEqual([['Baru kedua', 3], ['Baru', 2]]);
    expect((await api('get', '/entries/baru')).body.data.number).toBe(2);

    await admin('delete', `/${old.id}`).expect(204);
    expect(await numbers()).toEqual([['Baru kedua', 2], ['Baru', 1]]);
  });

  it('memberi slug dan nomor berbeda untuk judul sama yang disimpan bersamaan', async () => {
    const made = await Promise.all([1, 2, 3].map(() => create({ status: 'publik' })));
    expect(made.map((e) => e.slug).toSorted((a, b) => a.localeCompare(b))).toEqual(['leg-day', 'leg-day-2', 'leg-day-3']);
    expect(new Set(made.map((e) => e.number)).size).toBe(3);
  });

  it('memberi slug sah untuk judul emoji', async () => {
    expect((await create({ title: '🔥' })).slug).toBe('catatan');
  });

  it('mempertahankan slug yang sudah terbit saat judul diganti', async () => {
    const entry = await create({ status: 'publik' });
    const res = await admin('patch', `/${entry.id}`).send({ title: 'Judul baru', updated_at: entry.updated_at }).expect(200);
    expect(res.body.data).toMatchObject({ title: 'Judul baru', slug: 'leg-day', published_at: entry.published_at });
  });

  it('memberi 409 saat catatan sudah berubah sejak dibuka', async () => {
    const entry = await create();
    await admin('patch', `/${entry.id}`).send({ excerpt: 'a', updated_at: entry.updated_at }).expect(200);
    await admin('patch', `/${entry.id}`).send({ excerpt: 'b', updated_at: entry.updated_at }).expect(409);
  });

  it('memberi 422 untuk slug yang bentrok dan isian yang salah', async () => {
    await create({ slug: 'dipakai' });
    const taken = await admin('post', '').send({ title: 'x', category: 'gym', entry_date: '2026-12-27', slug: 'dipakai' }).expect(422);
    expect(taken.body.error.details.slug).toBeDefined();
    const bad = await admin('post', '').send({ title: ' ', category: '', entry_date: '2026-02-30' }).expect(422);
    expect(Object.keys(bad.body.error.details)).toEqual(['title', 'category', 'entry_date']);
    const unknown = await admin('post', '').send({ title: 'x', category: 'lain', entry_date: '2026-12-27' }).expect(422);
    expect(unknown.body.error.details.category).toBeDefined();
    await admin('get', '/bukan-uuid').expect(422);
  });

  it('menolak karakter NUL dan tag yang tidak bisa dibedakan', async () => {
    const send = (body: object) => admin('post', '').send({ title: 'x', category: 'gym', entry_date: '2026-12-27', ...body });
    await send({ body_md: 'a\0b' }).expect(422);
    await api('get', '/entries?search=%00').expect(422);
    await api('get', '/entries/%00').expect(422);
    await send({ tags: ['ポケモン'] }).expect(422);
    await send({ tags: ['C', 'C++'] }).expect(422);
    await create({ tags: ['C++'] });
    expect((await send({ tags: ['C'] }).expect(422)).body.error.details.tags).toBeDefined();
    await create({ tags: ['c++'] });
  });

  it('menghapus dari semua jalur dan membebaskan slug', async () => {
    const entry = await create({ status: 'publik' });
    await admin('delete', `/${entry.id}`).expect(204);
    await admin('get', `/${entry.id}`).expect(404);
    await admin('delete', `/${entry.id}`).expect(404);
    expect(await publicSlugs()).toEqual([]);
    expect((await create()).slug).toBe('leg-day');
  });

  it('mencari, menyaring, dan mengurutkan catatan publik', async () => {
    await create({ title: 'Berlari pagi', status: 'publik', entry_date: '2026-11-30', tags: ['Kardio'] });
    await create({ title: 'Menggambar Pikachu', category: 'gambar', status: 'publik', entry_date: '2026-12-01', body_md: 'latihan lari garis', tags: ['Sketsa', 'sketsa'] });
    expect(await publicSlugs()).toEqual(['menggambar-pikachu', 'berlari-pagi']);
    expect(await publicSlugs('?search=lari')).toEqual(['berlari-pagi', 'menggambar-pikachu']);
    expect(await publicSlugs('?category=gambar')).toEqual(['menggambar-pikachu']);
    expect(await publicSlugs('?tag=kardio')).toEqual(['berlari-pagi']);
    expect(await publicSlugs('?month=2026-11')).toEqual(['berlari-pagi']);
    expect(await publicSlugs(`?search=${encodeURIComponent(`"' or | & !:*`)}`)).toEqual([]);
  });

  it('menemukan kata beraksen dengan atau tanpa aksen', async () => {
    await create({ title: 'Main Pokémon', status: 'publik' });
    for (const word of ['pokemon', 'Pokémon', 'POKEMON', 'Poke\u0301mon']) expect(await publicSlugs(`?search=${encodeURIComponent(word)}`)).toEqual(['main-pokemon']);
  });

  it('menghitung catatan per bulan dan per tag', async () => {
    await create({ title: 'Berlari pagi', status: 'publik', entry_date: '2026-11-30', tags: ['Kardio'] });
    await create({ title: 'Menggambar Pikachu', status: 'publik', entry_date: '2026-12-01', tags: ['Sketsa', 'sketsa'] });
    expect((await api('get', '/archive-months')).body.data).toEqual([{ month: '2026-12', count: 1 }, { month: '2026-11', count: 1 }]);
    expect((await api('get', '/tags')).body.data).toHaveLength(2);
  });

  it('membagi halaman tanpa menggandakan catatan yang punya banyak tag', async () => {
    for (let i = 0; i < 3; i += 1) await create({ title: `Log ${i}`, status: 'publik', tags: ['a', 'b', 'c'] });
    const first = await api('get', '/entries?per_page=2').expect(200);
    expect(first.body.data).toHaveLength(2);
    expect(first.body.meta).toEqual({ current_page: 1, per_page: 2, total: 3, last_page: 2 });
    expect(await publicSlugs('?per_page=2&page=2')).toEqual(['log-0']);
    await api('get', '/entries?per_page=101').expect(422);
  });

  it('mencatat audit tanpa menyalin isi catatan', async () => {
    const entry = await create({ body_md: 'isi pribadi' });
    await admin('patch', `/${entry.id}`).send({ status: 'publik', body_md: 'lebih pribadi', updated_at: entry.updated_at }).expect(200);
    const { rows } = await app.get<Database>(DB).execute(sql`select action, old_values, new_values from audit_logs where auditable_type = 'entry' order by id`);
    expect(rows).toEqual([
      { action: 'created', old_values: null, new_values: { title: 'Leg day', status: 'privat' } },
      { action: 'updated', old_values: { status: 'privat', body_md: { length: 11 } }, new_values: { status: 'publik', body_md: { length: 13 } } },
    ]);
  });

  it('menyimpan jam yang opsional, dan menolak jam yang salah', async () => {
    const plain = await create({ title: 'Tanpa jam' });
    expect(plain.entry_time).toBeNull();
    const entry = await create({ title: 'Pakai jam', entry_time: '15:28' });
    expect(entry.entry_time).toBe('15:28');
    await admin('post', '').send({ title: 'x', category: 'gym', entry_date: '2026-12-27', entry_time: '25:00' }).expect(422);
    const cleared = await admin('patch', `/${entry.id}`).send({ entry_time: null, updated_at: entry.updated_at }).expect(200);
    expect(cleared.body.data.entry_time).toBeNull();
  });

  it('menyimpan kalori yang opsional, dan menolak angka yang salah', async () => {
    expect((await create({ title: 'Tanpa kalori' })).calories).toBeNull();
    const entry = await create({ title: 'Pakai kalori', calories: 210 });
    expect(entry.calories).toBe(210);
    for (const calories of [0, -5, 1.5, 10_001, '210']) {
      await admin('post', '').send({ title: 'x', category: 'gym', entry_date: '2026-12-27', calories }).expect(422);
    }
    const cleared = await admin('patch', `/${entry.id}`).send({ calories: null, updated_at: entry.updated_at }).expect(200);
    expect(cleared.body.data.calories).toBeNull();
  });
});
