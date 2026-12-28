import type { NestExpressApplication } from '@nestjs/platform-express';
import { sql } from 'drizzle-orm';
import request from 'supertest';
import { DB, type Database } from '../src/database/database.module.js';
import { loginAsAdmin, ORIGIN, resetDatabase } from './admin.js';
import { createApp } from './create-app.js';

const MISSING = '0190c3e2-7b1a-7c4e-9a51-3f2d8e6b1a00';

describe('events', () => {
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
  const admin = (method: Method, path = '') => api(method, `/admin/events${path}`).set('Cookie', cookie).set('Origin', ORIGIN);
  const event = { title: 'Reuni', kind: 'acara', starts_on: '2027-01-30', ends_on: '2027-02-02', start_time: '19:30', note: 'Di rumah' };
  const titles = async (path: string) => (await api('get', path).expect(200)).body.data.map((e: { title: string }) => e.title);
  const inDays = (days: number) => new Date(Date.now() + days * 86_400_000).toLocaleDateString('sv-SE', { timeZone: 'Asia/Jakarta' });

  it('menampilkan acara di setiap bulan yang dilewatinya', async () => {
    const { body } = await admin('post').send(event).expect(201);
    expect(body.data).toMatchObject(event);
    expect(await titles('/events?from=2027-01-01&to=2027-01-31')).toEqual(['Reuni']);
    expect(await titles('/events?from=2027-02-01&to=2027-02-28')).toEqual(['Reuni']);
    expect(await titles('/events?from=2027-02-03&to=2027-02-28')).toEqual([]);
    const { data } = (await api('get', '/events?from=2027-01-01&to=2027-01-31')).body;
    expect(Object.keys(data[0]).toSorted()).toEqual(['ends_on', 'id', 'kind', 'note', 'start_time', 'starts_on', 'title']);
  });

  it('acara terdekat memuat yang sedang berlangsung, tanpa yang sudah lewat, paling banyak empat', async () => {
    const add = (title: string, from: number, to = from) => admin('post').send({ ...event, title, starts_on: inDays(from), ends_on: inDays(to) }).expect(201);
    await add('Kemarin', -1);
    await add('Berlangsung', -2, 1);
    await add('Hari ini', 0);
    for (const day of [5, 3, 9]) await add(`Hari ${day}`, day);
    expect(await titles('/events/upcoming')).toEqual(['Berlangsung', 'Hari ini', 'Hari 3', 'Hari 5']);
  });

  it('ulang tahun pemilik muncul tiap tahun, tanpa tahun lahir dan tanpa bisa diedit sebagai acara', async () => {
    const save = (input: object) => api('put', '/admin/profile').set('Cookie', cookie).set('Origin', ORIGIN).send({ name: 'Budi', ...input }).expect(200);
    const profile = (await save({ birth_date: '1990-06-15' })).body.data;
    for (const year of [2027, 2028]) {
      const { body, text } = await api('get', `/events?from=${year}-06-01&to=${year}-06-30`).expect(200);
      expect(body.data).toEqual([{ id: `ulang-tahun-${year}`, title: 'Ulang Tahun Admin', kind: 'ulang-tahun', starts_on: `${year}-06-15`, ends_on: `${year}-06-15`, start_time: null, note: '' }]);
      expect(text).not.toContain('1990');
    }
    expect(await titles('/events?from=2028-05-20&to=2028-06-15')).toEqual(['Ulang Tahun Admin']);
    expect(await titles('/events?from=2027-07-01&to=2027-07-31')).toEqual([]);
    expect(await titles('/events/upcoming')).toEqual(['Ulang Tahun Admin']);
    expect((await admin('get', '?from=2027-06-01&to=2027-06-30').expect(200)).body.data).toEqual([]);

    const moved = (await save({ birth_date: `1990-${inDays(0).slice(5).replace('02-29', '02-28')}`, updated_at: profile.updated_at })).body.data;
    await admin('post').send({ ...event, title: 'Besok', starts_on: inDays(1), ends_on: inDays(1) }).expect(201);
    expect(await titles('/events/upcoming')).toEqual(expect.arrayContaining(['Ulang Tahun Admin', 'Besok']));
    await save({ birth_date: null, updated_at: moved.updated_at });
    expect(await titles('/events/upcoming')).toEqual(['Besok']);
  });

  it('bisa diedit dan dihapus, dan menolak versi lama', async () => {
    const { id, updated_at } = (await admin('post').send(event).expect(201)).body.data;
    await admin('put', `/${id}`).send({ ...event, title: 'Reuni SMA', updated_at }).expect(200);
    await admin('put', `/${id}`).send({ ...event, updated_at }).expect(409);
    await admin('delete', `/${id}`).expect(204);
    await admin('get', `/${id}`).expect(404);
    expect(await titles('/events?from=2027-01-01&to=2027-12-31')).toEqual([]);
  });

  it('menolak isian yang salah, rentang terlalu panjang, dan akses tanpa sesi', async () => {
    const bad = await admin('post').send({ ...event, title: ' ', kind: 'pesta', ends_on: '2027-01-01', start_time: '25:00' }).expect(422);
    expect(Object.keys(bad.body.error.details)).toEqual(expect.arrayContaining(['title', 'kind', 'start_time']));
    expect((await admin('post').send({ ...event, ends_on: '2027-01-01' }).expect(422)).body.error.details.ends_on).toBeDefined();
    await api('get', '/events?from=2020-01-01&to=2027-01-01').expect(422);
    await api('get', '/events').expect(422);
    const paths: [Method, string][] = [['get', ''], ['post', ''], ['get', `/${MISSING}`], ['put', `/${MISSING}`], ['delete', `/${MISSING}`]];
    for (const [method, path] of paths) await api(method, `/admin/events${path}`).set('Origin', ORIGIN).expect(401);
  });

  it('migrasinya memuat libur resmi 2026 dan 2027', async () => {
    const { readFile } = await import('node:fs/promises');
    await app.get<Database>(DB).execute(sql.raw(await readFile('drizzle/0014_official_holidays.sql', 'utf8')));
    const { rows } = await app.get<Database>(DB).execute(sql`select extract(year from starts_on)::int as year, kind, sum(ends_on - starts_on + 1)::int as days from events group by 1, 2 order by 1, 2`);
    expect(rows).toEqual([{ year: 2026, kind: 'libur', days: 17 }, { year: 2026, kind: 'cuti', days: 8 }, { year: 2027, kind: 'libur', days: 18 }, { year: 2027, kind: 'cuti', days: 8 }]);
  });
});
