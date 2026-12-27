import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import { loginAsAdmin, ORIGIN, resetDatabase } from './admin.js';
import { createApp } from './create-app.js';

describe('aktivitas', () => {
  let app: NestExpressApplication;
  let cookie: string;

  beforeEach(async () => {
    app = await createApp();
    await resetDatabase(app);
    cookie = await loginAsAdmin(app);
  });
  afterEach(() => app.close());

  type Method = 'get' | 'post' | 'put' | 'delete';
  const admin = (method: Method, path: string) => request(app.getHttpServer())[method](`/api/v1/admin${path}`).set('Cookie', cookie).set('Origin', ORIGIN);
  const log = async (query = '') => (await admin('get', `/activity${query}`).expect(200)).body;

  it('mencatat apa yang berubah di tiap jenis data, dan semuanya punya waktu dibuat', async () => {
    const experience = { company: 'Toko', role: 'Kasir', started: '2020-01', ended: null, summary: '' };
    const project = { title: 'Situs', year: 2026, links: undefined };
    const event = { title: 'Reuni', kind: 'acara', starts_on: '2027-01-30', ends_on: '2027-01-30' };
    const category = { name: 'Musik', icon: 'heart', color: 'sky', position: 5, show_in_gallery: false };
    const cases: [string, string, object, object, object, object][] = [
      ['experience', '/experiences', experience, { role: 'Manajer' }, { role: 'Kasir' }, { role: 'Manajer' }],
      ['project', '/projects', project, { stack: ['React'] }, { stack: [] }, { stack: ['React'] }],
      ['event', '/events', event, { start_time: '19:30' }, { start_time: null }, { start_time: '19:30' }],
      ['category', '/categories', category, { color: 'coral' }, { color: 'sky' }, { color: 'coral' }],
    ];
    for (const [type, path, body, change, before, after] of cases) {
      const { data } = (await admin('post', path).send(body).expect(201)).body;
      expect(Date.parse(data.created_at)).toBeGreaterThan(0);
      expect(data.created_by).toContain('@');
      const { data: changed } = (await admin('put', `${path}/${data.id}`).send({ ...body, ...change, updated_at: data.updated_at }).expect(200)).body;
      expect(changed.created_at).toBe(data.created_at);
      expect(changed.updated_at > data.updated_at).toBe(true);
      await admin('delete', `${path}/${data.id}`).expect(204);
      const rows = (await log(`?type=${type}`)).data;
      expect(rows.map((row: { action: string }) => row.action)).toEqual(['deleted', 'updated', 'created']);
      expect(rows[1]).toMatchObject({ type, by_admin: true, actor: data.created_by, old_values: before, new_values: after });
      // Nama tetap terbaca walau datanya sudah dihapus.
      expect(rows.every((row: { subject: string | null }) => row.subject)).toBe(true);
    }
  });

  it('mencatat perubahan Profil tanpa isi tanggal lahirnya', async () => {
    const base = { name: 'Penguji', links: [{ label: 'GitHub', url: 'https://github.com' }] };
    const first = (await admin('put', '/profile').send(base).expect(200)).body.data;
    await admin('put', '/profile').send({ ...base, headline: 'Dev', birth_date: '1990-02-03', updated_at: first.updated_at }).expect(200);
    const body = await log('?type=profile');
    expect(body.data[0]).toMatchObject({ action: 'updated', old_values: { headline: '', birth_date: null }, new_values: { headline: 'Dev', birth_date: null } });
    expect(Object.keys(body.data[0].new_values).toSorted()).toEqual(['birth_date', 'headline']);
    expect(JSON.stringify(body)).not.toContain('1990-02-03');
  });

  it('memuat aktivitas pengunjung di Mading dan percobaan login, terbaru dulu, dan bisa disaring', async () => {
    await request(app.getHttpServer()).post('/api/v1/board/notes').set('Origin', ORIGIN).set('X-Forwarded-For', '203.0.113.7').send({ body: 'Halo', color: 'biru' }).expect(201);
    await request(app.getHttpServer()).post('/api/v1/auth/login').set('Origin', ORIGIN).set('X-Forwarded-For', '203.0.113.8').send({ email: 'orang@example.test', password: 'salah-semua', code: '000000' }).expect(401);
    const { data } = await log('?by=pengunjung');
    expect(data.map((row: { action: string; ip: string; subject: string | null }) => [row.action, row.ip, row.subject])).toEqual([['login_failed', '203.0.113.8', null], ['created', '203.0.113.7', 'Halo']]);
    expect((await log('?by=admin')).data.every((row: { by_admin: boolean }) => row.by_admin)).toBe(true);
    expect((await log('?page=2')).data).toEqual([]);
    await admin('get', '/activity?type=ngawur').expect(422);
  });

  it('waktu dan akun admin tidak ikut terkirim ke pengunjung', async () => {
    await admin('put', '/profile').send({ name: 'Penguji' }).expect(200);
    await admin('post', '/experiences').send({ company: 'Toko', role: 'Kasir', started: '2020-01' }).expect(201);
    await admin('post', '/projects').send({ title: 'Situs', year: 2026, status: 'publik' }).expect(201);
    await admin('post', '/categories').send({ name: 'Musik', icon: 'heart', color: 'sky', position: 5, show_in_gallery: false }).expect(201);
    await admin('post', '/entries').send({ title: 'Latihan', category: 'musik', status: 'publik', entry_date: '2026-12-01' }).expect(201);
    await admin('post', '/events').send({ title: 'Reuni', kind: 'acara', starts_on: '2027-01-30', ends_on: '2027-01-30' }).expect(201);
    await admin('post', '/board/notes').send({ body: 'Halo', color: 'biru' }).expect(201);
    for (const path of ['/profile', '/experiences', '/projects', '/projects/situs', '/categories', '/entries', '/entries/latihan', '/events?from=2027-01-01&to=2027-01-31', '/events/upcoming', '/board/notes']) {
      const text = JSON.stringify((await request(app.getHttpServer()).get(`/api/v1${path}`).expect(200)).body);
      expect(text, path).not.toMatch(/created_by|updated_by|reviewed_by|@/);
    }
    expect((await admin('get', '/entries')).body.data[0].updated_by).toContain('@');
  });

  it('hanya untuk admin, dan tidak bisa diubah', async () => {
    await request(app.getHttpServer()).get('/api/v1/admin/activity').expect(401);
    for (const method of ['post', 'put', 'delete'] as const) await admin(method, '/activity').expect(404);
  });
});
