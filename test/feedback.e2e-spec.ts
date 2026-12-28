import type { NestExpressApplication } from '@nestjs/platform-express';
import { sql } from 'drizzle-orm';
import request from 'supertest';
import { DB, type Database } from '../src/database/database.module.js';
import { FeedbackService } from '../src/feedback/feedback.service.js';
import { loginAsAdmin, ORIGIN, resetDatabase } from './admin.js';
import { createApp } from './create-app.js';

const MISSING = '0190c3e2-7b1a-7c4e-9a51-3f2d8e6b1a00';

describe('kritik dan saran', () => {
  let app: NestExpressApplication;
  let cookie: string;

  beforeEach(async () => {
    app = await createApp();
    await resetDatabase(app);
    cookie = await loginAsAdmin(app);
  });
  afterEach(() => app.close());

  type Method = 'get' | 'post' | 'put' | 'delete';
  const send = (body: object, ip = '203.0.113.7') => request(app.getHttpServer()).post('/api/v1/feedback').set('Origin', ORIGIN).set('X-Forwarded-For', ip).set('User-Agent', 'PerambanRahasia/1.0').send(body);
  const admin = (method: Method, path = '') => request(app.getHttpServer())[method](`/api/v1/admin/feedback${path}`).set('Cookie', cookie).set('Origin', ORIGIN);
  const rows = async (query: ReturnType<typeof sql>) => (await app.get<Database>(DB).execute(query)).rows;

  it('tersimpan tanpa alamat IP dan browser pengirimnya, juga di log aktivitas', async () => {
    const res = await send({ body: '  Tombolnya kekecilan\u202e di HP  ' }).expect(204);
    expect(res.text).toBe('');
    expect(res.get('Set-Cookie')).toBeUndefined();
    const { data, counts } = (await admin('get').expect(200)).body;
    expect(data).toEqual([{ id: expect.any(String), body: 'Tombolnya kekecilan di HP', read_at: null, created_at: expect.any(String) }]);
    expect(counts).toEqual({ baru: 1, dibaca: 0 });
    const stored = JSON.stringify([await rows(sql`select * from feedback`), await rows(sql`select * from audit_logs where auditable_type = 'feedback'`)]);
    expect(stored).toContain('created');
    expect(stored).not.toContain('203.0.113');
    expect(stored).not.toContain('PerambanRahasia');
  });

  it('satu pesan per jaringan per hari, juga saat dikirim serentak', async () => {
    const both = await Promise.all([send({ body: 'Satu' }), send({ body: 'Dua' })]);
    expect(both.map(({ status }) => status).toSorted((a, b) => a - b)).toEqual([204, 429]);
    await send({ body: 'Jaringan lain' }, '203.0.113.8').expect(204);
    await send({ body: 'IPv6 pertama' }, '2001:db8:1:2::1').expect(204);
    await send({ body: 'IPv6 satu rumah' }, '2001:db8:1:2::99').expect(429);
  });

  it('kode pengirim dilupakan setelah sehari', async () => {
    await send({ body: 'Baru' }).expect(204);
    await send({ body: 'Lama' }, '203.0.113.8').expect(204);
    await rows(sql`update feedback set created_at = now() - interval '25 hours' where body = 'Lama'`);
    await app.get(FeedbackService).forgetSenders();
    expect(await rows(sql`select body, sender is null as forgotten from feedback order by body`)).toEqual([{ body: 'Baru', forgotten: false }, { body: 'Lama', forgotten: true }]);
  });

  it('menolak pesan kosong, kepanjangan, isian asing, dan jebakan bot', async () => {
    for (const body of [{}, { body: ' \u200b ' }, { body: 'a'.repeat(1001) }, { body: 'Halo', nama: 'x' }, { body: 'Halo', website: 'spam' }]) {
      await send(body).expect(422);
      await new Promise((done) => setTimeout(done, 0));
    }
    expect(await rows(sql`select id from feedback`)).toEqual([]);
  });

  it('admin bisa menandai dan menghapus, pengunjung tidak bisa membaca apa pun', async () => {
    await send({ body: 'Tolong tambah tag' }).expect(204);
    const [{ id }] = (await admin('get').expect(200)).body.data;
    expect((await admin('put', `/${id}`).send({ read: true }).expect(200)).body.data.read_at).toEqual(expect.any(String));
    expect((await admin('get').expect(200)).body.data).toEqual([]);
    expect((await admin('get', '?status=dibaca').expect(200)).body).toMatchObject({ data: [{ id }], counts: { baru: 0, dibaca: 1 } });
    await admin('put', `/${id}`).send({ read: false }).expect(200);
    await admin('delete', `/${id}`).expect(204);
    await admin('delete', `/${id}`).expect(404);
    expect((await admin('get').expect(200)).body.counts).toEqual({ baru: 0, dibaca: 0 });
    const log = await request(app.getHttpServer()).get('/api/v1/admin/activity?type=feedback').set('Cookie', cookie).expect(200);
    expect(log.body.data.map((row: { action: string }) => row.action)).toEqual(['deleted', 'updated', 'updated', 'created']);
    expect(log.text).not.toContain('Tolong tambah tag');

    await request(app.getHttpServer()).get('/api/v1/feedback').expect(404);
    const paths: [Method, string][] = [['get', ''], ['put', `/${MISSING}`], ['delete', `/${MISSING}`]];
    for (const [method, path] of paths) await request(app.getHttpServer())[method](`/api/v1/admin/feedback${path}`).set('Origin', ORIGIN).expect(401);
    await request(app.getHttpServer()).post('/api/v1/feedback').set('Origin', 'https://jahat.example').send({ body: 'x' }).expect(403);
  });
});
