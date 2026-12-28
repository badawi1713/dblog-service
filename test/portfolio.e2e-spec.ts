import type { NestExpressApplication } from '@nestjs/platform-express';
import { sql } from 'drizzle-orm';
import request from 'supertest';
import sharp from 'sharp';
import { DB, type Database } from '../src/database/database.module.js';
import { loginAsAdmin, ORIGIN, resetDatabase } from './admin.js';
import { createApp } from './create-app.js';

const MISSING = '0190c3e2-7b1a-7c4e-9a51-3f2d8e6b1a00';

describe('portfolio', () => {
  let app: NestExpressApplication;
  let cookie: string;

  beforeEach(async () => {
    app = await createApp();
    await resetDatabase(app);
    cookie = await loginAsAdmin(app);
  });
  afterEach(() => app.close());

  type Method = 'get' | 'post' | 'put' | 'delete';
  const api = (method: Method, path: string) => request(app.getHttpServer())[method](`/api/v1${path}`);
  const admin = (method: Method, path: string) => api(method, `/admin${path}`).set('Cookie', cookie).set('Origin', ORIGIN);
  const upload = async () => {
    const file = await sharp({ create: { width: 40, height: 20, channels: 3, background: '#1F6B45' } }).png().toBuffer();
    return (await admin('post', '/media').field('alt', 'Kotak').attach('file', file, 'a.png').expect(201)).body.data;
  };
  const addProject = async (body: object = {}) =>
    (await admin('post', '/projects').send({ title: 'Toko Daring', year: 2025, ...body }).expect(201)).body.data;
  const editable = ({ id: _id, slug: _slug, cover, published_at: _at, created_at: _made, created_by: _by, updated_by: _to, ...rest }: Record<string, any>) => ({ ...rest, cover_id: cover?.id ?? null });

  it('menolak semua endpoint admin tanpa sesi', async () => {
    const paths: [Method, string][] = [
      ['get', '/profile'], ['put', '/profile'], ['get', '/projects'], ['post', '/projects'],
      ['get', `/projects/${MISSING}`], ['put', `/projects/${MISSING}`], ['delete', `/projects/${MISSING}`],
      ['post', '/experiences'], ['get', `/experiences/${MISSING}`], ['put', `/experiences/${MISSING}`], ['delete', `/experiences/${MISSING}`],
    ];
    for (const [method, path] of paths) await api(method, `/admin${path}`).set('Origin', ORIGIN).expect(401);
  });

  describe('profil', () => {
    it('kosong sebelum diisi, lalu tersimpan sebagai satu baris', async () => {
      expect((await api('get', '/profile').expect(200)).body).toEqual({ data: null });
      const links = [{ label: 'Email', url: 'mailto:a@example.test' }, { label: 'GitHub', url: 'https://github.com/contoh' }];
      const saved = (await admin('put', '/profile').send({ name: 'Nama Uji', greeting: ' Halo! ', favorite: '☕ Kopi Susu', skills: ['React'], links }).expect(200)).body.data;
      expect((await api('get', '/profile')).body.data).toMatchObject({ greeting: 'Halo!', favorite: '☕ Kopi Susu' });
      await admin('put', '/profile').send({ name: 'Nama Baru', greeting: 'a'.repeat(61), updated_at: saved.updated_at }).expect(422);
      await admin('put', '/profile').send({ name: 'Nama Baru', updated_at: saved.updated_at }).expect(200);
      expect((await api('get', '/profile')).body.data).toMatchObject({ name: 'Nama Baru', greeting: '', favorite: '', skills: [], links: [], photo: null });
      expect((await app.get<Database>(DB).execute(sql`select count(*)::int as n from profile`)).rows).toEqual([{ n: 1 }]);
    });

    it('memberi 409 untuk versi lama dan untuk dua pengisian pertama yang bersamaan', async () => {
      const both = await Promise.all([admin('put', '/profile').send({ name: 'A' }), admin('put', '/profile').send({ name: 'B' })]);
      expect(both.map((r) => r.status).toSorted((a, b) => a - b)).toEqual([200, 409]);
      await admin('put', '/profile').send({ name: 'C', updated_at: '2020-01-01T00:00:00.000Z' }).expect(409);
    });

    it('mengirim umur ke pengunjung tanpa tanggal lahirnya', async () => {
      const born = (days: number) => {
        const [year, ...rest] = new Date(Date.now() + days * 86_400_000).toLocaleDateString('sv-SE', { timeZone: 'Asia/Jakarta' }).split('-');
        return [Number(year) - 30, ...rest].join('-').replace('-02-29', '-03-01');
      };
      const first = (await admin('put', '/profile').send({ name: 'A', birth_date: born(-2) }).expect(200)).body.data;
      expect(first).toMatchObject({ birth_date: born(-2), age: 30 });
      const visitor = await api('get', '/profile').expect(200);
      expect(visitor.body.data).toMatchObject({ age: 30, zodiac: first.zodiac });
      expect(first.zodiac).toEqual(expect.any(String));
      expect(visitor.text).not.toContain('birth');
      expect(visitor.text).not.toContain(born(-2));
      const second = (await admin('put', '/profile').send({ name: 'A', birth_date: born(2), updated_at: first.updated_at }).expect(200)).body.data;
      expect(second.age).toBe(29);
      await admin('put', '/profile').send({ name: 'A', birth_date: '2999-01-01', updated_at: second.updated_at }).expect(422);
      expect((await admin('put', '/profile').send({ name: 'A', updated_at: second.updated_at }).expect(200)).body.data).toMatchObject({ birth_date: null, age: null, zodiac: null });
    });

    it('paspornya hanya mengirim umur, bulan, atau zodiak sesuai pilihan', async () => {
      let updated_at: string | null = null;
      const seen = async (passport: object) => {
        updated_at = (await admin('put', '/profile').send({ name: 'A', birth_date: '1990-08-10', updated_at, ...passport }).expect(200)).body.data.updated_at;
        return (await api('get', '/profile').expect(200)).body.data;
      };
      expect(await seen({})).toMatchObject({ passport_badge: 'Warga db-log', passport_shows: 'umur', age: expect.any(Number), month: null });
      expect(await seen({ passport_badge: 'Kuli Koding', passport_shows: 'bulan' })).toMatchObject({ passport_badge: 'Kuli Koding', age: null, month: 8, zodiac: 'leo' });
      expect(await seen({ passport_badge: '', passport_shows: 'zodiak' })).toMatchObject({ passport_badge: '', age: null, month: null, zodiac: 'leo' });
      for (const bad of [{ passport_badge: 'a'.repeat(15) }, { passport_shows: 'tanggal' }]) await admin('put', '/profile').send({ name: 'A', updated_at, ...bad }).expect(422);
    });

    it.each(['javascript:alert(1)', 'data:text/html,x', 'contoh.com', 'mailto:', 'https://'])('menolak tautan %s', async (url) => {
      const res = await admin('put', '/profile').send({ name: 'A', links: [{ label: 'x', url }] }).expect(422);
      expect(res.body.error.details['links.0.url']).toBeDefined();
    });
  });

  describe('proyek', () => {
    it.each(['draft', 'privat'])('menyembunyikan proyek %s dan gambarnya', async (status) => {
      const image = await upload();
      const project = await addProject({ status, cover_id: image.id });
      expect((await api('get', '/projects')).body.data).toEqual([]);
      await api('get', '/projects/toko-daring').expect(404);
      await api('get', `/media/${image.id}`).expect(404);
      await admin('put', `/projects/${project.id}`).send({ ...editable(project), status: 'publik' }).expect(200);
      await api('get', '/projects/toko-daring').expect(200);
      await api('get', `/media/${image.id}`).expect(200);
      await admin('delete', `/projects/${project.id}`).expect(204);
      await api('get', '/projects/toko-daring').expect(404);
      await api('get', `/media/${image.id}`).expect(404);
    });

    it('mengurutkan menurut posisi lalu tahun', async () => {
      for (const [title, position, year] of [['c', 2, 2026], ['b', 1, 2020], ['a', 1, 2024]] as const) await addProject({ title, position, year, status: 'publik' });
      expect((await api('get', '/projects')).body.data.map((p: { title: string }) => p.title)).toEqual(['a', 'b', 'c']);
    });

    it('memberi slug berbeda dan mempertahankannya setelah terbit', async () => {
      const [first, second] = await Promise.all([addProject({ status: 'publik' }), addProject()]);
      expect([first.slug, second.slug].toSorted((a, b) => a.localeCompare(b))).toEqual(['toko-daring', 'toko-daring-2']);
      const renamed = (await admin('put', `/projects/${first.id}`).send({ ...editable(first), title: 'Nama lain' }).expect(200)).body.data;
      expect(renamed.slug).toBe(first.slug);
      await admin('put', `/projects/${first.id}`).send({ ...editable(first), title: 'Versi lama' }).expect(409);
    });

    it('menolak isian yang salah', async () => {
      const res = await admin('post', '/projects').send({ title: ' ', year: 25, url: 'javascript:alert(1)', repo_url: 'x', cover_id: null }).expect(422);
      expect(Object.keys(res.body.error.details).toSorted((a, b) => a.localeCompare(b))).toEqual(['repo_url', 'title', 'url', 'year']);
      await admin('post', '/projects').send({ title: 'x', year: 2025, cover_id: MISSING }).expect(422);
      await admin('get', `/projects/${MISSING}`).expect(404);
    });
  });

  it('membuka foto profil ke publik hanya selama dipakai', async () => {
    const image = await upload();
    const saved = (await admin('put', '/profile').send({ name: 'A', photo_id: image.id }).expect(200)).body.data;
    expect(saved.photo).toEqual({ id: image.id, width: 40, height: 20, alt: 'Kotak' });
    await api('get', `/media/${image.id}`).expect(200);
    await admin('put', '/profile').send({ name: 'A', updated_at: saved.updated_at }).expect(200);
    await api('get', `/media/${image.id}`).expect(404);
  });

  it('mengurutkan pengalaman dari yang masih berjalan, dan memeriksa periodenya', async () => {
    const add = (company: string, started: string, ended: string | null) => admin('post', '/experiences').send({ company, role: 'Frontend', started, ended });
    await add('Lama', '2020-01', '2022-03').expect(201);
    const now = (await add('Sekarang', '2022-04', null).expect(201)).body.data;
    expect((await add('Terbalik', '2022-04', '2022-03').expect(422)).body.error.details.ended).toBeDefined();
    await add('Satu bulan', '2019-05', '2019-05').expect(201);
    const list = async () => (await api('get', '/experiences').expect(200)).body.data;
    expect((await list()).map((e: { company: string; ended: string | null }) => [e.company, e.ended])).toEqual([['Sekarang', null], ['Lama', '2022-03'], ['Satu bulan', '2019-05']]);
    const { id, created_at: _made, created_by: _by, updated_by: _to, ...body } = now;
    await admin('put', `/experiences/${id}`).send({ ...body, ended: '2026-12' }).expect(200);
    await admin('put', `/experiences/${id}`).send(body).expect(409);
    await admin('delete', `/experiences/${id}`).expect(204);
    await admin('delete', `/experiences/${id}`).expect(404);
    expect(await list()).toHaveLength(2);
  });

  it('mengisi galeri dengan catatan bersampul dari kategori galeri', async () => {
    const image = await upload();
    const base = { category: 'gambar', entry_date: '2026-12-27', status: 'publik' };
    await admin('post', '/entries').send({ ...base, title: 'Tanpa' }).expect(201);
    await admin('post', '/entries').send({ ...base, title: 'Dengan', cover_id: image.id }).expect(201);
    await admin('post', '/entries').send({ ...base, title: 'Kategori lain', category: 'gym', cover_id: image.id }).expect(201);
    const { body } = await api('get', '/entries?gallery=true').expect(200);
    expect(body.data.map((e: { title: string }) => e.title)).toEqual(['Dengan']);
    expect(body.meta.total).toBe(1);
  });
});
