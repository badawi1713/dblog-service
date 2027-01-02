import type { NestExpressApplication } from '@nestjs/platform-express';
import sharp from 'sharp';
import request from 'supertest';
import { loginAsAdmin, ORIGIN, resetDatabase } from './admin.js';
import { createApp } from './create-app.js';

const MISSING = '0190c3e2-7b1a-7c4e-9a51-3f2d8e6b1a00';

describe('goals', () => {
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
  const input = { name: 'Kamera', price: 18_000_000, target_at: '2027-06-01T10:00:00+07:00' };
  const add = async (body: object = {}) => (await admin('post', '/goals').send({ ...input, ...body }).expect(201)).body.data;
  const publicGoals = async () => (await api('get', '/goals').expect(200)).body.data;

  it('menolak semua endpoint admin tanpa sesi', async () => {
    const paths: [Method, string][] = [['get', ''], ['post', ''], ['get', `/${MISSING}`], ['put', `/${MISSING}`], ['post', `/${MISSING}/savings`], ['delete', `/${MISSING}/savings/${MISSING}`], ['delete', `/${MISSING}`]];
    for (const [method, path] of paths) await api(method, `/admin/goals${path}`).set('Origin', ORIGIN).expect(401);
  });

  it('tertutup sampai ditampilkan, lalu urut dari target terdekat dengan yang terbeli di bawah', async () => {
    const hidden = await add();
    expect(hidden).toMatchObject({ saved: 0, is_public: false, bought: false, target_at: '2027-06-01T03:00:00.000Z' });
    expect(await publicGoals()).toEqual([]);
    await add({ name: 'Jauh', is_public: true, target_at: '2028-01-01T00:00:00+07:00' });
    await add({ name: 'Dekat', is_public: true, target_at: '2027-02-01T00:00:00+07:00' });
    await add({ name: 'Terbeli', is_public: true, bought: true, target_at: '2027-01-01T00:00:00+07:00' });
    const shown = await publicGoals();
    expect(shown.map(({ name }: { name: string }) => name)).toEqual(['Dekat', 'Jauh', 'Terbeli']);
    expect(Object.keys(shown[0]).sort()).toEqual(['bought', 'cover', 'deposits', 'id', 'last_saved_on', 'name', 'note', 'price', 'saved', 'target_at', 'url']);
  });

  it('mencatat tiap kali menabung, juga yang bersamaan, dan menjumlahnya dengan saldo awal', async () => {
    const { id } = await add({ opening: 1_000_000, is_public: true });
    const save = (body: object) => admin('post', `/goals/${id}/savings`).send({ amount: 100_000, saved_on: '2027-01-02', ...body });
    await Promise.all([1, 2, 3, 4].map(() => save({}).expect(200)));
    await save({ amount: 50_000, saved_on: '2027-01-05' }).expect(200);
    const goal = (await admin('get', `/goals/${id}`).expect(200)).body.data;
    expect(goal).toMatchObject({ opening: 1_000_000, saved: 1_450_000, deposits: 5, last_saved_on: '2027-01-05' });
    expect(goal.savings.map(({ amount }: { amount: number }) => amount)).toEqual([50_000, 100_000, 100_000, 100_000, 100_000]);
    expect((await publicGoals())[0]).toMatchObject({ saved: 1_450_000, deposits: 5, last_saved_on: '2027-01-05' });

    for (const amount of [0, -5, 1.5, '100', undefined]) expect((await save({ amount }).expect(422)).body.error.details.amount).toBeDefined();
    expect((await save({ saved_on: 'kemarin' }).expect(422)).body.error.details.saved_on).toBeDefined();
    await save({ amount: 1_000_000_000_000 }).expect(422);
    await admin('post', `/goals/${MISSING}/savings`).send({ amount: 1, saved_on: '2027-01-02' }).expect(404);

    const other = await add({ name: 'Lain' });
    await admin('delete', `/goals/${other.id}/savings/${goal.savings[0].id}`).expect(404);
    expect((await admin('delete', `/goals/${id}/savings/${goal.savings[0].id}`).expect(200)).body.data).toMatchObject({ saved: 1_400_000, deposits: 4, last_saved_on: '2027-01-02' });
    await admin('delete', `/goals/${id}/savings/${goal.savings[0].id}`).expect(404);
    const { data } = (await admin('get', '/activity?type=goal').expect(200)).body;
    expect(data).toHaveLength(8);
    expect(data[0]).toMatchObject({ action: 'updated', subject: 'Kamera', old_values: { saved: 1_450_000 }, new_values: { saved: 1_400_000 } });
  });

  it('mengubah, menolak versi lama, dan menghapus', async () => {
    const goal = await add({ is_public: true });
    expect(goal.url).toBe('');
    const body = { ...input, url: ' https://www.tokopedia.com/toko/kamera?src=a ', price: 15_000_000, bought: true, is_public: true, updated_at: goal.updated_at };
    expect((await admin('put', `/goals/${goal.id}`).send(body).expect(200)).body.data).toMatchObject({ price: 15_000_000, bought: true, url: 'https://www.tokopedia.com/toko/kamera?src=a' });
    await admin('put', `/goals/${goal.id}`).send(body).expect(409);
    await admin('delete', `/goals/${goal.id}`).expect(204);
    await admin('get', `/goals/${goal.id}`).expect(404);
    expect(await publicGoals()).toEqual([]);
  });

  it('memeriksa isian', async () => {
    const wrong: [object, string][] = [[{ name: ' ' }, 'name'], [{ price: 0 }, 'price'], [{ price: null }, 'price'], [{ price: 1.5 }, 'price'], [{ price: 1e13 }, 'price'], [{ opening: -1 }, 'opening'], ...['tokopedia.com/kamera', 'javascript:alert(1)', 'ftp://toko.com/a', `https://toko.com/${'a'.repeat(2000)}`].map((url): [object, string] => [{ url }, 'url']), [{ target_at: '' }, 'target_at'], [{ target_at: '2027-06-01' }, 'target_at'], [{ cover_id: MISSING }, 'cover_id']];
    for (const [change, field] of wrong) expect((await admin('post', '/goals').send({ ...input, ...change }).expect(422)).body.error.details[field], field).toBeDefined();
  });

  it('membuka gambarnya untuk publik hanya selama targetnya tampil', async () => {
    const png = await sharp({ create: { width: 30, height: 30, channels: 3, background: '#335577' } }).png().toBuffer();
    const { id } = (await admin('post', '/media').field('alt', 'Kamera').attach('file', png, 'a.png').expect(201)).body.data;
    const goal = await add({ cover_id: id });
    expect(goal.cover).toMatchObject({ id, alt: 'Kamera' });
    await api('get', `/media/${id}`).expect(404);
    await admin('put', `/goals/${goal.id}`).send({ ...input, cover_id: id, is_public: true, updated_at: goal.updated_at }).expect(200);
    await api('get', `/media/${id}`).expect(200);
    await admin('delete', `/goals/${goal.id}`).expect(204);
    await api('get', `/media/${id}`).expect(404);
  });

  it('membuat gambar pratinjau link hanya untuk target yang tampil', async () => {
    const png = await sharp({ create: { width: 30, height: 30, channels: 3, background: '#335577' } }).png().toBuffer();
    const { id } = (await admin('post', '/media').field('alt', 'Kamera').attach('file', png, 'a.png').expect(201)).body.data;
    for (const body of [{}, { cover_id: id, name: 'Kamera & <b>lensa</b> 📷', opening: 18_000_000, bought: true }]) {
      const goal = await add({ is_public: true, ...body });
      const res = await api('get', `/goals/${goal.id}/card`).expect(200).expect('Content-Type', 'image/jpeg');
      expect(res.headers['cache-control']).toBe('public, max-age=3600');
      expect(await sharp(res.body).metadata()).toMatchObject({ format: 'jpeg', width: 1200, height: 630 });
    }
    const hidden = await add();
    await api('get', `/goals/${hidden.id}/card`).expect(404);
    await api('get', `/goals/${MISSING}/card`).expect(404);
  });
});
