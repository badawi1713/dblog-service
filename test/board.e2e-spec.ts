import type { NestExpressApplication } from '@nestjs/platform-express';
import { sql } from 'drizzle-orm';
import { readdir } from 'node:fs/promises';
import sharp from 'sharp';
import request from 'supertest';
import { ENV, type Env } from '../src/config/env.js';
import { BoardService } from '../src/board/board.service.js';
import { Notifier } from '../src/notify/notifier.service.js';
import { DB, type Database } from '../src/database/database.module.js';
import { loginAsAdmin, ORIGIN, resetDatabase } from './admin.js';
import { createApp } from './create-app.js';

const MISSING = '0190c3e2-7b1a-7c4e-9a51-3f2d8e6b1a00';

describe('papan', () => {
  let app: NestExpressApplication;
  let cookie: string;

  beforeEach(async () => {
    app = await createApp();
    await resetDatabase(app);
    cookie = await loginAsAdmin(app);
  });
  afterEach(() => app.close());

  type Method = 'get' | 'post' | 'put' | 'delete';
  const visitor = (method: Method, path = '', ip = '203.0.113.7', owner = '') =>
    request(app.getHttpServer())[method](`/api/v1/board/notes${path}`).set('Origin', ORIGIN).set('X-Forwarded-For', ip).set('Cookie', owner);
  const admin = (method: Method, path = '') => request(app.getHttpServer())[method](`/api/v1/admin/board/notes${path}`).set('Cookie', cookie).set('Origin', ORIGIN);
  const db = () => app.get<Database>(DB);
  const submit = async (ip?: string, body = 'Halo!') => {
    const res = await visitor('post', '', ip).send({ name: 'Budi', body, color: 'biru' }).expect(201);
    return { note: res.body.data, owner: res.get('Set-Cookie')![0]!.split(';')[0]!, header: res.get('Set-Cookie')![0]! };
  };
  const approve = (note: { id: string; updated_at: string }, reply = '') => admin('put', `/${note.id}/review`).send({ status: 'tampil', reply, updated_at: note.updated_at });
  const shown = async () => (await visitor('get').expect(200)).body.data;

  it('baru tampil setelah disetujui, lengkap dengan balasan dan waktunya', async () => {
    const { note, owner, header } = await submit();
    expect(header).toMatch(/HttpOnly/);
    expect(note).toMatchObject({ status: 'menunggu', reviewed_at: null });
    expect(await shown()).toEqual([]);
    expect((await visitor('get', '/mine', undefined, owner)).body.data).toHaveLength(1);
    expect((await visitor('get', '/mine')).body.data).toEqual([]);

    await approve(note, '👍').expect(200);
    const [seen] = await shown();
    expect(seen).toMatchObject({ name: 'Budi', body: 'Halo!', color: 'biru', reply: '👍', by_admin: false });
    expect(seen.reviewed_at).not.toBeNull();
    expect(seen.updated_at).toBe(seen.created_at);
  });

  it('mengabari admin untuk kiriman baru dan yang isinya berubah, bukan yang ditolak atau disimpan tanpa perubahan', async () => {
    const told = vi.spyOn(app.get(Notifier), 'noteWaiting');
    const { note, owner } = await submit();
    expect(told).toHaveBeenLastCalledWith({ name: 'Budi', body: 'Halo!', image: false, edited: false });
    await visitor('post').send({ name: 'Budi', body: 'Lagi', color: 'biru' }).expect(429);
    await visitor('put', `/${note.id}`, undefined, owner).send({ name: 'Budi', body: 'Halo!', color: 'biru' }).expect(200);
    expect(told).toHaveBeenCalledTimes(1);
    await visitor('put', `/${note.id}`, undefined, owner).send({ name: 'Budi', body: 'Halo lagi', color: 'biru' }).expect(200);
    expect(told).toHaveBeenLastCalledWith({ name: 'Budi', body: 'Halo lagi', image: false, edited: true });
    await admin('post').send({ name: '', body: 'Dari admin', color: 'biru' }).expect(201);
    expect(told).toHaveBeenCalledTimes(2);
  });

  it('tidak membuka IP, status, atau kunci pemilik ke pengunjung', async () => {
    const { note, owner } = await submit();
    await approve(note).expect(200);
    const keys = ['body', 'by_admin', 'color', 'created_at', 'id', 'image', 'name', 'pokemon', 'reply', 'reply_pokemon', 'reviewed_at', 'styles', 'updated_at'];
    expect(Object.keys((await shown())[0]).toSorted()).toEqual(keys);
    expect(Object.keys((await visitor('get', '/mine', undefined, owner)).body.data[0]).toSorted()).toEqual([...keys, 'status'].toSorted());
  });

  it('menempel stiker Pokémon, dan menggantinya harus direview ulang', async () => {
    await db().execute(sql`insert into pokemon (number, name, types, stats, genders, sprite) select n, 'Uji ' || n, '{fire}', '{1,1,1,1,1,1}', '{none}', 'data:image/png;base64,iVBORw==' from generate_series(1, 2) n`);
    const send = { name: 'Budi', body: 'Halo!', color: 'biru' };
    for (const wrong of [0, 1026, 'x']) expect((await visitor('post').send({ ...send, pokemon: wrong }).expect(422)).body.error.details.pokemon).toBeDefined();
    const res = await visitor('post').send({ ...send, pokemon: 1 }).expect(201);
    const owner = res.get('Set-Cookie')![0]!.split(';')[0]!;
    await approve(res.body.data).expect(200);
    expect((await shown())[0].pokemon).toEqual({ number: 1, name: 'Uji 1' });
    // Balasan admin boleh Pokémon saja, dan ikut hilang saat isinya diganti penulisnya.
    const answer = (extra: object) => admin('put', `/${res.body.data.id}/review`).send({ status: 'tampil', reply: '', updated_at: res.body.data.updated_at, ...extra });
    expect((await answer({ reply_pokemon: 0 }).expect(422)).body.error.details.reply_pokemon).toBeDefined();
    await answer({ reply_pokemon: 2 }).expect(200);
    expect((await shown())[0]).toMatchObject({ pokemon: { number: 1 }, reply: '', reply_pokemon: { number: 2, name: 'Uji 2' } });
    const edit = (pokemon: number | null) => visitor('put', `/${res.body.data.id}`, undefined, owner).send({ ...send, pokemon }).expect(200);
    expect((await edit(1)).body.data.status).toBe('tampil');
    expect((await edit(2)).body.data).toMatchObject({ status: 'menunggu', pokemon: { number: 2 }, reply_pokemon: null });
    expect((await edit(null)).body.data.pokemon).toBeNull();
    // Formulir bergambar mengirim semuanya sebagai teks.
    const picture = await sharp({ create: { width: 20, height: 20, channels: 3, background: 'red' } }).png().toBuffer();
    const form = admin('post').attach('file', picture, 'a.png');
    for (const [key, value] of Object.entries({ ...send, styles: '[]', website: '', image: undefined, pokemon: '2' })) if (value !== undefined) form.field(key, value);
    expect((await form.expect(201)).body.data).toMatchObject({ pokemon: { number: 2 }, image: { width: 20 } });
  });

  it('membatasi satu catatan per jaringan per hari, juga untuk kiriman serentak dan setelah dihapus', async () => {
    const send = (ip: string) => visitor('post', '', ip).send({ body: 'x', color: 'kuning' });
    const both = await Promise.all([send('203.0.113.7'), send('203.0.113.7')]);
    expect(both.map((r) => r.status).toSorted((a, b) => a - b)).toEqual([201, 429]);
    const { note, owner } = await submit('203.0.113.8');
    await visitor('delete', `/${note.id}`, undefined, owner).expect(204);
    expect((await send('203.0.113.8').expect(429)).body.error.details.body).toBeDefined();
    // Satu pelanggan IPv6 memegang satu blok /64.
    await send('2001:db8:1:2::1').expect(201);
    await send('2001:db8:1:2:ffff::9').expect(429);
    await send('2001:db8:1:3::1').expect(201);
    // Alamat palsu di depan daftar tidak dipercaya, hanya yang ditulis proxy.
    await send('198.51.100.1, 203.0.113.7').expect(429);
    // Kemarin tidak ikut dihitung.
    await db().execute(sql`update board_notes set posted_on = posted_on - 1`);
    await send('203.0.113.7').expect(201);
  });

  it('hanya penulisnya yang bisa mengedit dan menghapus, dan hasil edit direview ulang', async () => {
    const { note, owner } = await submit();
    await approve(note, '🎉').expect(200);
    const other = (await submit('203.0.113.9')).owner;
    const edit = { name: 'Budi', body: 'Isi baru', color: 'hijau' };
    for (const key of ['', other, 'db_papan=salah']) {
      await visitor('put', `/${note.id}`, '203.0.113.20', key).send(edit).expect(404);
      await visitor('delete', `/${note.id}`, '203.0.113.21', key).expect(404);
    }
    // Mencoret kata bisa membalik artinya, jadi format yang berubah ikut direview ulang.
    const styled = (await submit('203.0.113.10'));
    await approve(styled.note).expect(200);
    const restyle = (styles: unknown) => visitor('put', `/${styled.note.id}`, undefined, styled.owner).send({ name: 'Budi', body: 'Halo!', color: 'biru', styles });
    expect((await restyle([]).expect(200)).body.data.status).toBe('tampil');
    expect((await restyle([[0, 4, 's']]).expect(200)).body.data).toMatchObject({ status: 'menunggu', styles: [[0, 4, 's']] });
    await restyle([[0, 6, 's']]).expect(422);
    // Isi yang sama tidak menurunkan catatannya.
    expect((await visitor('put', `/${note.id}`, undefined, owner).send({ name: 'Budi', body: 'Halo!', color: 'biru' }).expect(200)).body.data.status).toBe('tampil');
    const edited = (await visitor('put', `/${note.id}`, undefined, owner).send(edit).expect(200)).body.data;
    expect(edited).toMatchObject({ ...edit, status: 'menunggu', reply: '', reviewed_at: null, created_at: note.created_at });
    expect(edited.updated_at > note.created_at).toBe(true);
    expect(await shown()).toEqual([]);
    // Persetujuan untuk isi lama tidak berlaku bagi isi baru.
    await approve(note).expect(409);
    await visitor('delete', `/${note.id}`, undefined, owner).expect(204);
    await approve(edited).expect(404);
  });

  it('merekap setiap perubahan beserta IP-nya, dan menghapus IP setelah 90 hari', async () => {
    const { note, owner } = await submit();
    await approve(note).expect(200);
    await visitor('put', `/${note.id}`, '198.51.100.4', owner).send({ body: 'Baru', color: 'biru' }).expect(200);
    await visitor('delete', `/${note.id}`, '198.51.100.5', owner).expect(204);
    const log = async () => (await admin('get', `/${note.id}/history`).expect(200)).body.data;
    expect((await log()).map((row: { action: string; ip: string; by_admin: boolean }) => [row.action, row.by_admin])).toEqual([['created', false], ['reviewed', true], ['updated', false], ['deleted', false]]);
    expect((await log()).filter((row: { by_admin: boolean }) => !row.by_admin).map((row: { ip: string }) => row.ip)).toEqual(['203.0.113.7', '198.51.100.4', '198.51.100.5']);
    const deleted = (await admin('get', '?status=dihapus').expect(200)).body;
    expect(deleted.data[0]).toMatchObject({ id: note.id, ip: '203.0.113.7' });
    expect(deleted.counts).toEqual({ menunggu: 0, tampil: 0, ditolak: 0, dihapus: 1 });

    await request(app.getHttpServer()).post('/api/v1/auth/login').set('Origin', ORIGIN).send({ email: 'orang@example.test', password: 'salah-semua', code: '000000' }).expect(401);
    await app.get(BoardService).forgetOldAddresses();
    expect((await log())[0].ip).toBe('203.0.113.7');
    await db().execute(sql`update board_notes set created_at = created_at - interval '91 days'`);
    await db().execute(sql`update audit_logs set created_at = created_at - interval '91 days'`);
    await app.get(BoardService).forgetOldAddresses();
    expect((await log()).filter((row: { by_admin: boolean }) => !row.by_admin).every((row: { ip: string | null }) => row.ip === null)).toBe(true);
    expect((await db().execute(sql`select count(*)::int as n from audit_logs where actor_id is null and ip is not null`)).rows).toEqual([{ n: 0 }]);
    expect((await db().execute(sql`select ip, network from board_notes`)).rows).toEqual([{ ip: null, network: null }]);
  });

  it('menolak link, isi kosong, asal lain, dan antrean yang penuh', async () => {
    for (const body of ['https://phishing.test', '   ', 'a'.repeat(256)]) await visitor('post', '', '203.0.113.30').send({ body, color: 'biru' }).expect(422);
    await visitor('post', '', '203.0.113.31').set('Origin', 'https://jahat.test').send({ body: 'x', color: 'biru' }).expect(403);
    // Isi yang mirip HTML disimpan sebagai teks biasa.
    expect((await submit('203.0.113.32', '<iframe src=x></iframe>')).note.body).toBe('<iframe src=x></iframe>');
    await db().execute(sql`insert into board_notes (body, color) select 'x', 'biru' from generate_series(1, 200)`);
    await visitor('post', '', '203.0.113.33').send({ body: 'x', color: 'biru' }).expect(429);
  });

  it('membatasi percobaan beruntun dari satu alamat', async () => {
    const codes: number[] = [];
    for (let i = 0; i < 7; i += 1) codes.push((await visitor('post', '', '203.0.113.40').send({ body: '', color: 'biru' })).status);
    expect(codes).toEqual([422, 422, 422, 422, 422, 429, 429]);
  });

  describe('gambar', () => {
    const photo = (width = 2000, height = 1000) => sharp({ create: { width, height, channels: 3, background: '#cfe7fb' } }).withExif({ IFD3: { GPSLatitudeRef: 'S' } }).jpeg().toBuffer();
    const files = async () => (await readdir(app.get<Env>(ENV).MEDIA_DIR).catch(() => [] as string[])).length;
    const send = (file: Buffer, ip = '203.0.113.50') => visitor('post', '', ip).field('body', 'Lihat ini').field('color', 'biru').field('name', 'Rani').attach('file', file, 'foto.jpg');
    const view = (id: string, key = '') => request(app.getHttpServer()).get(`/api/v1/media/${id}`).set('Cookie', key);

    it('dikecilkan, dibersihkan, dan hanya terlihat orang lain setelah disetujui', async () => {
      const res = await send(await photo()).expect(201);
      const owner = res.get('Set-Cookie')![0]!.split(';')[0]!;
      const { image } = res.body.data;
      expect(image).toMatchObject({ width: 800, height: 400, alt: 'Gambar dari Rani' });
      await view(image.id).expect(404);
      await view(image.id, (await submit('203.0.113.51')).owner).expect(404);
      const mine = await view(image.id, owner).buffer().expect(200);
      expect(mine.get('Cache-Control')).toContain('no-store');
      expect(await sharp(mine.body).metadata()).toMatchObject({ format: 'webp', width: 800 });
      expect((await sharp(mine.body).metadata()).exif).toBeUndefined();
      await view(image.id, cookie).expect(200);
      await approve(res.body.data).expect(200);
      await view(image.id).expect(200);
      expect((await shown())[0].image.id).toBe(image.id);
    });

    it('gambar yang diganti atau dihapus benar-benar hilang, dan pergantiannya direview ulang', async () => {
      const start = await files();
      const res = await send(await photo()).expect(201);
      const owner = res.get('Set-Cookie')![0]!.split(';')[0]!;
      const { id, image } = res.body.data;
      await approve(res.body.data).expect(200);
      const same = { name: 'Rani', body: 'Lihat ini', color: 'biru' };
      expect((await visitor('put', `/${id}`, undefined, owner).send(same).expect(200)).body.data).toMatchObject({ status: 'tampil', image: { id: image.id } });
      const swapped = (await visitor('put', `/${id}`, undefined, owner).field(same).attach('file', await photo(500, 500), 'b.jpg').expect(200)).body.data;
      expect(swapped).toMatchObject({ status: 'menunggu', image: { width: 500 } });
      await view(image.id, cookie).expect(404);
      expect(await files()).toBe(start + 1);
      const without = (await visitor('put', `/${id}`, undefined, owner).send({ ...same, image: 'lepas' }).expect(200)).body.data;
      expect(without.image).toBeNull();
      expect(await files()).toBe(start);
      await visitor('put', `/${id}`, undefined, owner).field(same).attach('file', await photo(500, 500), 'b.jpg').expect(200);
      await visitor('delete', `/${id}`, undefined, owner).expect(204);
      expect(await files()).toBe(start);
      const log = (await admin('get', `/${id}/history`)).body.data;
      expect(log.map((row: { action: string; new_values: { image?: boolean } | null }) => [row.action, row.new_values?.image])).toEqual([['created', true], ['reviewed', undefined], ['updated', true], ['updated', false], ['updated', true], ['deleted', undefined]]);
    });

    const gif = (frames: number, width = 600, height = 300) => sharp(Buffer.concat(Array.from({ length: frames }, (_, i) => Buffer.alloc(width * height * 3, (i * 40) % 256))), { raw: { width, height: height * frames, channels: 3, pageHeight: height } }).gif({ delay: Array(frames).fill(90) }).toBuffer();

    it('GIF tetap bergerak, punya versi diam, dan ikut hilang bersama catatannya', async () => {
      const start = await files();
      const res = await send(await gif(3)).expect(201);
      const owner = res.get('Set-Cookie')![0]!.split(';')[0]!;
      const { id, image } = res.body.data;
      expect(image).toMatchObject({ width: 480, height: 240, animated: true });
      const still = () => request(app.getHttpServer()).get(`/api/v1/media/${image.id}?diam=1`);
      await still().expect(404);
      const moving = await view(image.id, owner).buffer().expect(200);
      expect(await sharp(moving.body, { animated: true }).metadata()).toMatchObject({ format: 'webp', pages: 3, pageHeight: 240, delay: [90, 90, 90] });
      const first = await still().set('Cookie', owner).buffer().expect(200);
      expect((await sharp(first.body).metadata()).pages ?? 1).toBe(1);
      expect(await files()).toBe(start + 2);
      await approve(res.body.data).expect(200);
      await still().expect(200);
      expect((await shown())[0].image.animated).toBe(true);
      await visitor('delete', `/${id}`, undefined, owner).expect(204);
      expect(await files()).toBe(start);
    });

    it('GIF satu frame dianggap gambar biasa, dan yang kepanjangan atau rusak ditolak', async () => {
      const start = await files();
      expect((await send(await gif(151, 8, 8), '203.0.113.60').expect(422)).body.error.details.file[0]).toContain('kepanjangan');
      await send(await gif(21, 1600, 1200), '203.0.113.60').expect(422);
      await send(Buffer.concat([Buffer.from('GIF89a'), Buffer.alloc(400, 7)]), '203.0.113.60').expect(422);
      expect(await files()).toBe(start);
      const { image } = (await send(await gif(1), '203.0.113.60').expect(201)).body.data;
      expect(image).toMatchObject({ animated: false });
      expect(await files()).toBe(start + 1);
      await request(app.getHttpServer()).get(`/api/v1/media/${image.id}?diam=1`).set('Cookie', cookie).expect(200);
      expect(await files()).toBe(start + 1);
    });

    it('menolak berkas palsu dan terlalu besar, dan tidak meninggalkan berkas saat jatahnya habis', async () => {
      const start = await files();
      await send(Buffer.from('<svg onload="alert(1)"></svg>')).expect(422);
      await send(Buffer.alloc(2 * 1024 * 1024 + 1)).expect(413);
      await send(Buffer.concat([Buffer.from('GIF89a'), Buffer.alloc(5 * 1024 * 1024)])).expect(413);
      const file = await photo(300, 300);
      const both = await Promise.all([send(file), send(file)]);
      expect(both.map((r) => r.status).toSorted((a, b) => a - b)).toEqual([201, 429]);
      expect(await files()).toBe(start + 1);
      await visitor('post', '', '203.0.113.60').field('body', 'x').field('color', 'biru').attach('file', file, 'a.jpg').attach('file', file, 'b.jpg').expect((r) => { if (r.status < 400) throw new Error('dua gambar diterima'); });
      expect(await files()).toBe(start + 1);
    });
  });

  it('menerima warna netral dan menolak warna di luar daftar', async () => {
    for (const color of ['putih', 'abu-abu']) expect((await admin('post').send({ name: '', body: 'Netral', color }).expect(201)).body.data.color).toBe(color);
    await admin('post').send({ name: '', body: 'Netral', color: 'hitam' }).expect(422);
  });

  it('admin bisa menempel tanpa batas harian, dan endpoint admin butuh sesi', async () => {
    for (const body of ['Satu', 'Dua']) await admin('post').send({ name: 'Dzaky', body, color: 'ungu' }).expect(201);
    expect((await shown()).map((n: { body: string; by_admin: boolean }) => [n.body, n.by_admin])).toEqual([['Dua', true], ['Satu', true]]);
    const paths: [Method, string][] = [['get', ''], ['post', ''], ['get', `/${MISSING}/history`], ['put', `/${MISSING}/review`], ['delete', `/${MISSING}`]];
    for (const [method, path] of paths) await request(app.getHttpServer())[method](`/api/v1/admin/board/notes${path}`).set('Origin', ORIGIN).expect(401);
  });
});
