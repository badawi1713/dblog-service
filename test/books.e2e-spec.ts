import type { NestExpressApplication } from '@nestjs/platform-express';
import sharp from 'sharp';
import request from 'supertest';
import { loginAsAdmin, ORIGIN, resetDatabase } from './admin.js';
import { createApp } from './create-app.js';

const MISSING = '0190c3e2-7b1a-7c4e-9a51-3f2d8e6b1a00';

describe('books', () => {
  let app: NestExpressApplication;
  let cookie: string;

  beforeEach(async () => {
    app = await createApp();
    await resetDatabase(app);
    cookie = await loginAsAdmin(app);
  });
  afterEach(() => app.close());

  type Method = 'get' | 'post' | 'put' | 'patch' | 'delete';
  const api = (method: Method, path: string) => request(app.getHttpServer())[method](`/api/v1${path}`);
  const admin = (method: Method, path: string) => api(method, `/admin${path}`).set('Cookie', cookie).set('Origin', ORIGIN);
  const add = async (body: object = {}) => (await admin('post', '/books').send({ title: 'Laskar Pelangi', pages: 300, ...body }).expect(201)).body.data;
  const note = (book_id: string | null, pages_read: number | null, body: object = {}) =>
    admin('post', '/entries').send({ title: 'Baca', category: 'gym', entry_date: '2027-01-02', status: 'publik', book_id, pages_read, ...body });
  const progress = async (id: string) => (await admin('get', `/books/${id}`).expect(200)).body.data.read;

  it('menolak semua endpoint tanpa sesi', async () => {
    const paths: [Method, string][] = [['get', ''], ['post', ''], ['get', `/${MISSING}`], ['put', `/${MISSING}`], ['delete', `/${MISSING}`]];
    for (const [method, path] of paths) await api(method, `/admin/books${path}`).set('Origin', ORIGIN).expect(401);
  });

  it('menjumlah halaman dari semua catatan, dan tiap catatan menunjukkan progres sampai hari itu', async () => {
    const book = await add({ author: 'Andrea Hirata' });
    expect(book).toMatchObject({ author: 'Andrea Hirata', pages: 300, read: 0, entry_count: 0, last_read_on: null });
    // Ditulis tidak urut tanggal, dan satu di antaranya privat.
    await note(book.id, 50, { title: 'Hari kedua', entry_date: '2027-01-02' }).expect(201);
    await note(book.id, 20, { title: 'Hari pertama', entry_date: '2027-01-01', status: 'privat' }).expect(201);
    const { body } = await api('get', '/entries/hari-kedua').expect(200);
    expect(body.data).toMatchObject({ pages_read: 50, book: { title: 'Laskar Pelangi', author: 'Andrea Hirata', pages: 300, read: 70 } });
    const [row] = (await admin('get', '/books').expect(200)).body.data;
    expect(row).toMatchObject({ read: 70, entry_count: 2, last_read_on: '2027-01-02' });
  });

  it('menyimpan tahun, sinopsis, dan sampul, dan sampulnya publik hanya selama ada catatan publiknya', async () => {
    const png = await sharp({ create: { width: 20, height: 30, channels: 3, background: 'red' } }).png().toBuffer();
    const image = (await admin('post', '/media').field('alt', 'Sampul merah').attach('file', png, 'sampul.png').expect(201)).body.data;
    const book = await add({ year: 2005, synopsis: 'Sepuluh anak di Belitung.', cover_id: image.id });
    expect(book).toMatchObject({ year: 2005, synopsis: 'Sepuluh anak di Belitung.', cover: { id: image.id, width: 20, height: 30, alt: 'Sampul merah' } });
    await api('get', `/media/${image.id}`).expect(404);

    const entry = (await note(book.id, 5, { status: 'privat' }).expect(201)).body.data;
    await api('get', `/media/${image.id}`).expect(404);
    await admin('patch', `/entries/${entry.id}`).send({ status: 'publik', updated_at: entry.updated_at }).expect(200);
    await api('get', `/media/${image.id}`).expect(200);
    expect((await api('get', '/entries/baca').expect(200)).body.data.book).toMatchObject({ year: 2005, synopsis: 'Sepuluh anak di Belitung.', cover: { id: image.id } });

    const bare = (await admin('put', `/books/${book.id}`).send({ title: book.title, pages: 300, updated_at: book.updated_at }).expect(200)).body.data;
    expect(bare).toMatchObject({ year: null, synopsis: '', cover: null });
    await api('get', `/media/${image.id}`).expect(404);
    for (const year of [999, 2101, 2005.5, '2005']) expect((await admin('post', '/books').send({ title: 'x', pages: 1, year }).expect(422)).body.error.details.year).toBeDefined();
    expect((await admin('post', '/books').send({ title: 'x', pages: 1, cover_id: MISSING }).expect(422)).body.error.details.cover_id).toBeDefined();
    expect((await admin('post', '/books').send({ title: 'x', pages: 1, synopsis: 'a'.repeat(2001) }).expect(422)).body.error.details.synopsis).toBeDefined();
  });

  it('menjumlah lama membaca per buku, dan mengosongkannya saat bukunya dilepas', async () => {
    const book = await add();
    const first = (await note(book.id, 20, { title: 'Satu', entry_date: '2027-01-01', minutes_read: 45 }).expect(201)).body.data;
    expect(first).toMatchObject({ minutes_read: 45, book: { minutes: 45 } });
    await note(book.id, 20, { title: 'Dua', minutes_read: 30 }).expect(201);
    await note(book.id, 20, { title: 'Tiga' }).expect(201);
    expect((await api('get', '/entries/satu').expect(200)).body.data.book.minutes).toBe(45);
    expect((await api('get', '/entries/tiga').expect(200)).body.data).toMatchObject({ minutes_read: null, book: { minutes: 75 } });
    expect((await admin('get', `/books/${book.id}`).expect(200)).body.data.minutes).toBe(75);

    for (const minutes_read of [0, 1441, 1.5, '30']) expect((await note(book.id, 1, { minutes_read }).expect(422)).body.error.details.minutes_read).toBeDefined();
    expect((await note(null, null, { minutes_read: 10 }).expect(422)).body.error.details.book_id).toBeDefined();

    const longer = (await admin('patch', `/entries/${first.id}`).send({ minutes_read: 60, updated_at: first.updated_at }).expect(200)).body.data;
    expect(longer).toMatchObject({ pages_read: 20, minutes_read: 60 });
    const { body } = await admin('patch', `/entries/${first.id}`).send({ book_id: null, pages_read: null, updated_at: longer.updated_at }).expect(200);
    expect(body.data).toMatchObject({ book: null, minutes_read: null });
  });

  it('catatan tanpa buku tetap seperti biasa, dan buku serta halamannya harus diisi bersama', async () => {
    expect((await note(null, null).expect(201)).body.data).toMatchObject({ book: null, pages_read: null });
    const book = await add();
    expect((await note(book.id, null).expect(422)).body.error.details.pages_read).toBeDefined();
    expect((await note(null, 10).expect(422)).body.error.details.book_id).toBeDefined();
    expect((await note(MISSING, 10).expect(422)).body.error.details.book_id).toBeDefined();
    for (const pages of [0, -1, 1.5, '10']) await note(book.id, pages as number).expect(422);
  });

  it('menolak bacaan yang melebihi tebal buku, juga saat dua catatan disimpan bersamaan', async () => {
    const book = await add({ pages: 100 });
    const first = (await note(book.id, 60).expect(201)).body.data;
    expect((await note(book.id, 41).expect(422)).body.error.details.pages_read[0]).toContain('40 halaman');

    const both = await Promise.all([note(book.id, 30), note(book.id, 30)]);
    expect(both.map(({ status }) => status).sort((a, b) => a - b)).toEqual([201, 422]);
    expect(await progress(book.id)).toBe(90);

    // Catatan yang diedit tidak menghitung halamannya sendiri dua kali.
    const edited = (await admin('patch', `/entries/${first.id}`).send({ pages_read: 70, updated_at: first.updated_at }).expect(200)).body.data;
    expect(await progress(book.id)).toBe(100);
    await admin('patch', `/entries/${first.id}`).send({ pages_read: 71, updated_at: edited.updated_at }).expect(422);
    expect((await note(book.id, 1).expect(422)).body.error.details.pages_read[0]).toContain('selesai');

    await admin('delete', `/entries/${first.id}`).expect(204);
    expect(await progress(book.id)).toBe(30);
  });

  it('buku bisa dilepas dari catatan', async () => {
    const book = await add();
    const entry = (await note(book.id, 10).expect(201)).body.data;
    await admin('patch', `/entries/${entry.id}`).send({ book_id: null, updated_at: entry.updated_at }).expect(422);
    const { body } = await admin('patch', `/entries/${entry.id}`).send({ book_id: null, pages_read: null, updated_at: entry.updated_at }).expect(200);
    expect(body.data).toMatchObject({ book: null, pages_read: null });
    expect(await progress(book.id)).toBe(0);
  });

  it('menjaga judul kembar, tebal yang terlalu kecil, perubahan bentrok, dan buku yang masih dipakai', async () => {
    const book = await add();
    expect((await admin('post', '/books').send({ title: 'laskar pelangi', pages: 1 }).expect(422)).body.error.details.title).toBeDefined();
    for (const pages of [0, 10_001, null]) expect((await admin('post', '/books').send({ title: 'x', pages }).expect(422)).body.error.details.pages).toBeDefined();
    const entry = (await note(book.id, 120).expect(201)).body.data;

    const put = (body: object) => admin('put', `/books/${book.id}`).send({ title: book.title, author: '', pages: 300, updated_at: book.updated_at, ...body });
    expect((await put({ pages: 119 }).expect(422)).body.error.details.pages[0]).toContain('120 halaman');
    expect((await put({ pages: 120 }).expect(200)).body.data).toMatchObject({ pages: 120, read: 120 });
    await put({ pages: 200 }).expect(409);

    expect((await admin('delete', `/books/${book.id}`).expect(422)).body.error.details.delete[0]).toContain('1 catatan');
    await admin('delete', `/entries/${entry.id}`).expect(204);
    await admin('delete', `/books/${book.id}`).expect(204);
    await admin('get', `/books/${book.id}`).expect(404);
    // Judul buku yang sudah dihapus boleh dipakai lagi.
    await add();
    const activity = (await admin('get', '/activity?type=book').expect(200)).body.data;
    expect(activity.map(({ action }: { action: string }) => action)).toEqual(['created', 'deleted', 'updated', 'created']);
    expect(activity[0].subject).toBe('Laskar Pelangi');
  });

  it('menyusun rak publik per tahun hanya dari catatan publik', async () => {
    const shelf = async () => (await api('get', '/bookshelf').expect(200)).body.data;
    const png = await sharp({ create: { width: 20, height: 30, channels: 3, background: 'red' } }).png().toBuffer();
    const image = (await admin('post', '/media').field('alt', 'Sampul').attach('file', png, 'a.png').expect(201)).body.data;
    const book = await add({ author: 'Andrea Hirata', cover_id: image.id });
    const other = await add({ title: 'Rahasia & <b>x</b>' });
    expect(await shelf()).toEqual([]);
    await note(other.id, 10, { status: 'privat' }).expect(201);
    expect(await shelf()).toEqual([]);
    await api('get', '/bookshelf/2027/card').expect(404);

    await note(book.id, 100, { title: 'Awal', entry_date: '2026-12-31', minutes_read: 60 }).expect(201);
    await note(book.id, 50, { title: 'Privat', status: 'privat', minutes_read: 500 }).expect(201);
    await note(book.id, 30, { title: 'Lanjut', entry_date: '2027-01-01' }).expect(201);
    await note(book.id, 20, { title: 'Terakhir', minutes_read: 45 }).expect(201);
    const years = await shelf();
    expect(years.map((one: { year: number; pages: number; minutes: number }) => [one.year, one.pages, one.minutes])).toEqual([[2027, 50, 45], [2026, 100, 60]]);
    expect(years[0].books).toEqual([{ id: book.id, title: 'Laskar Pelangi', author: 'Andrea Hirata', pages: 300, cover: expect.objectContaining({ id: image.id }), read_in_year: 50, read: 150, minutes: 45, finished: false, slug: 'terakhir' }]);

    for (const year of [2026, 2027]) {
      const res = await api('get', `/bookshelf/${year}/card`).expect(200).expect('Content-Type', 'image/jpeg');
      expect(await sharp(res.body).metadata()).toMatchObject({ width: 1200, height: 630 });
    }
    await api('get', '/bookshelf/2020/card').expect(404);
    await api('get', '/bookshelf/abc/card').expect(422);
  });
});
