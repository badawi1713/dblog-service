import type { NestExpressApplication } from '@nestjs/platform-express';
import { sql } from 'drizzle-orm';
import { generate } from 'otplib';
import request from 'supertest';
import { DB, type Database } from '../src/database/database.module.js';
import { ADMIN, ORIGIN, resetDatabase, seedAdmin } from './admin.js';
import { createApp } from './create-app.js';

describe('auth', () => {
  let app: NestExpressApplication;
  let secret: string;
  let ip = 0;

  beforeEach(async () => {
    app = await createApp();
    await resetDatabase(app);
    secret = await seedAdmin(app);
    ip += 1;
  });
  afterEach(() => app.close());

  const login = (body: object, origin = ORIGIN, from = `10.0.0.${ip}`) => request(app.getHttpServer())
    .post('/api/v1/auth/login').set('Origin', origin).set('X-Forwarded-For', from).send(body);
  const me = (cookie: string) => request(app.getHttpServer()).get('/api/v1/auth/me').set('Cookie', cookie);
  const code = () => generate({ secret });
  const cookieOf = (res: request.Response) => res.get('Set-Cookie')![0]!.split(';')[0]!;

  it('memberi cookie HttpOnly saat email, kata sandi, dan kode benar', async () => {
    const res = await login({ ...ADMIN, code: await code() }).expect(200);
    expect(res.body.data.email).toBe(ADMIN.email);
    expect(res.get('Set-Cookie')![0]).toMatch(/^jp_session=.+HttpOnly; SameSite=Lax/);
    await me(cookieOf(res)).expect(200);
  });

  it('memberi jawaban yang sama untuk kata sandi salah dan email tidak terdaftar', async () => {
    const wrong = await login({ ...ADMIN, password: 'salah', code: await code() }).expect(401);
    const unknown = await login({ ...ADMIN, email: 'lain@example.test', code: await code() }).expect(401);
    expect({ ...wrong.body.error, request_id: 0 }).toEqual({ ...unknown.body.error, request_id: 0 });
  });

  it.each([ADMIN.email, 'lain@example.test'])('mengunci %s setelah 5 kali gagal, walau isiannya benar', async (email) => {
    for (let i = 0; i < 5; i += 1) await login({ ...ADMIN, email, password: 'salah', code: '000000' }).expect(401);
    const res = await login({ ...ADMIN, email, code: await code() }).expect(429);
    expect(res.get('Retry-After')).toBe('60');
    expect(res.body.error.code).toBe('TOO_MANY_REQUESTS');
  });

  it('tidak ikut mengunci pemilik akun saat orang lain gagal login dari jaringan berbeda', async () => {
    for (let i = 0; i < 6; i += 1) await login({ ...ADMIN, password: 'salah', code: '000000' }, ORIGIN, '198.51.100.9');
    await login({ ...ADMIN, code: await code() }).expect(200);
  });

  it('menahan tebakan kode dari banyak jaringan setelah kata sandinya diketahui', async () => {
    for (let i = 0; i < 10; i += 1) await login({ ...ADMIN, code: '000000' }, ORIGIN, `198.51.100.${i}`).expect(401);
    await login({ ...ADMIN, code: await code() }).expect(401);
  });

  it('membuka kunci setelah waktunya lewat', async () => {
    for (let i = 0; i < 6; i += 1) await login({ ...ADMIN, password: 'salah', code: '000000' });
    await app.get<Database>(DB).execute(sql`update login_attempts set locked_until = now() - interval '1 second'`);
    await login({ ...ADMIN, code: await code() }).expect(200);
  });

  it('menolak kode TOTP yang sudah dipakai', async () => {
    const used = await code();
    await login({ ...ADMIN, code: used }).expect(200);
    await login({ ...ADMIN, code: used }).expect(401);
  });

  it('menolak Origin asing dan Origin kosong', async () => {
    await login({ ...ADMIN, code: await code() }, 'https://jahat.example').expect(403);
    await request(app.getHttpServer()).post('/api/v1/auth/login').send({}).expect(403);
  });

  it('mematikan sesi saat logout', async () => {
    const cookie = cookieOf(await login({ ...ADMIN, code: await code() }));
    await request(app.getHttpServer()).post('/api/v1/auth/logout').set('Origin', ORIGIN).set('Cookie', cookie).expect(204);
    await me(cookie).expect(401);
  });

  describe('ganti password', () => {
    const NEXT = 'kata-sandi-yang-baru';
    const change = (cookie: string, body: object, origin = ORIGIN) => request(app.getHttpServer())
      .put('/api/v1/auth/password').set('Origin', origin).set('Cookie', cookie).send(body);
    const signIn = async () => cookieOf(await login({ ...ADMIN, code: await code() }).expect(200));
    /** Satu kode hanya berlaku sekali, jadi langkah terakhirnya diputar balik alih-alih menunggu 30 detik. */
    const freeCode = async () => { await app.get<Database>(DB).execute(sql`update users set totp_last_step = 0`); return code(); };

    it('mengganti password, mengeluarkan perangkat lain, dan tidak mencatat isinya', async () => {
      const other = await signIn();
      await freeCode();
      const cookie = await signIn();
      await change(cookie, { current_password: ADMIN.password, new_password: NEXT, code: await freeCode() }).expect(204);
      await me(cookie).expect(200);
      await me(other).expect(401);
      await login({ ...ADMIN, code: await freeCode() }).expect(401);
      await login({ ...ADMIN, password: NEXT, code: await freeCode() }).expect(200);
      const { rows } = await app.get<Database>(DB).execute(sql`select * from audit_logs where action = 'password_changed'`);
      expect(rows).toHaveLength(1);
      expect(JSON.stringify(rows)).not.toMatch(/kata-sandi|argon2/);
    });

    it('menolak password lama atau kode yang salah dengan pesan yang sama', async () => {
      const cookie = await signIn();
      const wrong = await change(cookie, { current_password: 'salah', new_password: NEXT, code: await freeCode() }).expect(422);
      const badCode = await change(cookie, { current_password: ADMIN.password, new_password: NEXT, code: '000000' }).expect(422);
      expect(wrong.body.error.details).toEqual(badCode.body.error.details);
      await login({ ...ADMIN, code: await freeCode() }).expect(200);
    });

    it('mengunci setelah 5 kali salah, walau isiannya benar', async () => {
      const cookie = await signIn();
      for (let i = 0; i < 5; i += 1) await change(cookie, { current_password: 'salah', new_password: NEXT, code: '000000' }).expect(422);
      await change(cookie, { current_password: ADMIN.password, new_password: NEXT, code: await freeCode() }).expect(429);
    });

    it('menolak tanpa sesi, dari situs lain, terlalu pendek, dan password yang sama', async () => {
      const cookie = await signIn();
      const body = { current_password: ADMIN.password, new_password: NEXT, code: '123456' };
      await change('jp_session=ngawur', body).expect(401);
      await change(cookie, body, 'https://jahat.example').expect(403);
      expect((await change(cookie, { ...body, new_password: 'pendek' }).expect(422)).body.error.details.new_password).toBeDefined();
      expect((await change(cookie, { ...body, new_password: ADMIN.password }).expect(422)).body.error.details.new_password).toBeDefined();
    });
  });

  it('menolak sesi yang diam lebih dari 30 menit', async () => {
    const cookie = cookieOf(await login({ ...ADMIN, code: await code() }));
    await app.get<Database>(DB).execute(sql`update sessions set last_seen_at = now() - interval '31 minutes'`);
    await me(cookie).expect(401);
  });

  it('menjelaskan isian yang salah dengan 422', async () => {
    const res = await login({ email: 'bukan-email', password: '', code: '12' }).expect(422);
    expect(Object.keys(res.body.error.details)).toEqual(['email', 'password', 'code']);
    expect(res.body.error.request_id).toBe(res.get('X-Request-Id'));
  });

  it('memberi 400, bukan 500, untuk JSON rusak', async () => {
    await request(app.getHttpServer()).post('/api/v1/auth/login').set('Origin', ORIGIN)
      .set('Content-Type', 'application/json').send('{rusak').expect(400);
  });
});
