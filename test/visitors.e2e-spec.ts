import { Client } from 'pg';
import request from 'supertest';
import { VisitorsService } from '../src/visitors/visitors.service.js';
import { createApp } from './create-app.js';

const SITE = '0190c3e2-7b1a-7c4e-9a51-3f2d8e6b1a00';
const OTHER = '0190c3e2-7b1a-7c4e-9a51-3f2d8e6b1a01';
const person = (n: number) => `0190c3e2-7b1a-7c4e-9a51-0000000000${String(n).padStart(2, '0')}`;

describe('jumlah pengunjung', () => {
  const url = new URL(process.env.DATABASE_URL!);
  url.searchParams.set('options', '-c search_path=umami_tes');
  const env = { UMAMI_DATABASE_URL: url.href, UMAMI_WEBSITE_ID: SITE };
  let db: Client;

  beforeEach(async () => {
    db = new Client({ connectionString: process.env.DATABASE_URL! });
    await db.connect();
    await db.query('drop schema if exists umami_tes cascade; create schema umami_tes; create table umami_tes.website_event (website_id uuid not null, session_id uuid not null, event_type int not null default 1, created_at timestamptz not null)');
  });
  afterEach(async () => {
    await db.query('drop schema umami_tes cascade');
    await db.end();
  });
  /** Jam dinding WIB, sekian hari yang lalu. */
  const visit = (session: string, ago: number, time: string, { site = SITE, type = 1 } = {}) =>
    db.query(`insert into umami_tes.website_event values ($1, $2, $3, ((now() at time zone 'Asia/Jakarta')::date - $4::int + $5::time) at time zone 'Asia/Jakarta')`, [site, session, type, ago, time]);

  it('menghitung orang, bukan halaman, dan memotong hari menurut WIB', async () => {
    await visit(person(1), 0, '00:00');
    await visit(person(1), 0, '00:01');
    await visit(person(2), 0, '00:00');
    await visit(person(1), 1, '23:59');
    await visit(person(3), 2, '12:00');
    await visit(person(4), 0, '00:00', { site: OTHER });
    await visit(person(5), 0, '00:00', { type: 2 });
    const stats = await new VisitorsService(env).stats();
    expect(stats).toMatchObject({ today: 2, total: 3 });
    expect(stats!.days.map(({ count }) => count)).toEqual([1, 1, 2]);
    expect(stats!.since).toBe(stats!.days[0]!.date);
  });

  it('paling banyak tujuh hari, dan hari sepi tetap nol', async () => {
    await visit(person(1), 30, '12:00');
    await visit(person(1), 3, '12:00');
    const stats = await new VisitorsService(env).stats();
    expect(stats!.days.map(({ count }) => count)).toEqual([0, 0, 0, 1, 0, 0, 0]);
    expect(stats).toMatchObject({ today: 0, total: 1 });
  });

  it('disimpan lima menit, dan kosong saat belum ada data atau Umami mati', async () => {
    const service = new VisitorsService(env);
    await visit(person(1), 0, '00:00');
    await service.stats();
    await visit(person(2), 0, '00:00');
    expect((await service.stats())!.today).toBe(1);
    await db.query('truncate umami_tes.website_event');
    expect(await new VisitorsService(env).stats()).toBeNull();
    await db.query('drop table umami_tes.website_event');
    expect(await new VisitorsService(env).stats()).toBeNull();
  });

  it('tanpa Umami, alamatnya tetap menjawab', async () => {
    const app = await createApp();
    await request(app.getHttpServer()).get('/api/v1/visitors').expect(200, { data: null });
    await app.close();
  });
});
