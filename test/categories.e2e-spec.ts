import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import { loginAsAdmin, ORIGIN, resetDatabase } from './admin.js';
import { createApp } from './create-app.js';

const MISSING = '0190c3e2-7b1a-7c4e-9a51-3f2d8e6b1a00';

describe('categories', () => {
  let app: NestExpressApplication;
  let cookie: string;

  beforeEach(async () => {
    app = await createApp();
    await resetDatabase(app);
    cookie = await loginAsAdmin(app);
  });
  afterEach(() => app.close());

  type Method = 'get' | 'post' | 'put' | 'delete' | 'patch';
  const api = (method: Method, path: string) => request(app.getHttpServer())[method](`/api/v1${path}`);
  const admin = (method: Method, path: string) => api(method, `/admin${path}`).set('Cookie', cookie).set('Origin', ORIGIN);
  const add = async (body: object = {}) =>
    (await admin('post', '/categories').send({ name: 'Buku', icon: 'book', color: 'sky', position: 9, ...body }).expect(201)).body.data;
  const editable = ({ id: _id, slug: _slug, entry_count: _count, created_at: _made, created_by: _by, updated_by: _to, ...rest }: Record<string, unknown>) => rest;
  const slugs = async () => (await api('get', '/categories').expect(200)).body.data.map((c: { slug: string }) => c.slug);

  it('menolak semua endpoint admin tanpa sesi', async () => {
    const paths: [Method, string][] = [['get', ''], ['post', ''], ['get', `/${MISSING}`], ['put', `/${MISSING}`], ['delete', `/${MISSING}`]];
    for (const [method, path] of paths) await api(method, `/admin/categories${path}`).set('Origin', ORIGIN).expect(401);
  });

  it('kategori baru langsung bisa dipakai catatan, dan namanya bisa diganti tanpa memutus tautan', async () => {
    const book = await add();
    expect(await slugs()).toEqual(['gym', 'gambar', 'kode', 'buku']);
    await admin('post', '/entries').send({ title: 'Bab satu', category: 'buku', entry_date: '2026-12-27', status: 'publik' }).expect(201);

    await admin('put', `/categories/${book.id}`).send({ ...editable(book), name: 'Bacaan', color: 'pink' }).expect(200);
    const { body } = await api('get', '/entries?category=buku').expect(200);
    expect(body.data[0].category).toEqual({ slug: 'buku', name: 'Bacaan', icon: 'book', color: 'pink' });
    await admin('put', `/categories/${book.id}`).send(editable(book)).expect(409);

    // Nama lama boleh dipakai lagi, tetapi alamatnya tidak boleh sama.
    expect((await add()).slug).toBe('buku-2');
  });

  it('tidak membuka jumlah catatan privat ke publik', async () => {
    const { body } = await api('get', '/categories').expect(200);
    expect(Object.keys(body.data[0]).sort()).toEqual(['color', 'icon', 'name', 'show_in_gallery', 'slug']);
  });

  it('menolak nama kembar, nama tanpa huruf, serta ikon dan warna di luar daftar', async () => {
    const send = (body: object) => admin('post', '/categories').send({ name: 'Buku', icon: 'book', color: 'sky', ...body });
    expect((await send({ name: 'GYM' }).expect(422)).body.error.details.name).toBeDefined();
    expect((await send({ name: '🎨' }).expect(422)).body.error.details.name).toBeDefined();
    expect((await send({ name: ' ', icon: '<svg>', color: 'red;}' }).expect(422)).body.error.details).toMatchObject({ name: [expect.any(String)], icon: [expect.any(String)], color: [expect.any(String)] });
  });

  it('hanya menghapus kategori yang tidak dipakai, dan menyisakan paling sedikit satu', async () => {
    const book = await add();
    const entry = (await admin('post', '/entries').send({ title: 'x', category: 'buku', entry_date: '2026-12-27' }).expect(201)).body.data;
    const refused = await admin('delete', `/categories/${book.id}`).expect(422);
    expect(refused.body.error.details.delete[0]).toContain('1 catatan');
    await admin('patch', `/entries/${entry.id}`).send({ category: 'gym', updated_at: entry.updated_at }).expect(200);
    await admin('delete', `/categories/${book.id}`).expect(204);
    await admin('delete', `/categories/${book.id}`).expect(404);
    expect(await slugs()).not.toContain('buku');
    await admin('post', '/entries').send({ title: 'x', category: 'buku', entry_date: '2026-12-27' }).expect(422);

    await admin('delete', `/entries/${entry.id}`).expect(204);
    const all = (await admin('get', '/categories').expect(200)).body.data;
    const results = await Promise.all(all.map(({ id }: { id: string }) => admin('delete', `/categories/${id}`)));
    expect(results.filter((res) => res.status === 422)).toHaveLength(1);
    expect(await slugs()).toHaveLength(1);
  });
});
