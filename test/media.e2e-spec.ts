import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import sharp from 'sharp';
import { loginAsAdmin, ORIGIN, resetDatabase } from './admin.js';
import { createApp } from './create-app.js';

const picture = (width = 40, height = 20) => sharp({ create: { width, height, channels: 3, background: '#1F6B45' } });

describe('media', () => {
  let app: NestExpressApplication;
  let cookie: string;

  beforeEach(async () => {
    app = await createApp();
    await resetDatabase(app);
    cookie = await loginAsAdmin(app);
  });
  afterEach(() => app.close());

  const upload = (file: Buffer, name = 'foto.jpg') => request(app.getHttpServer()).post('/api/v1/admin/media')
    .set('Cookie', cookie).set('Origin', ORIGIN).field('alt', 'Kotak hijau').attach('file', file, name);
  const publish = (body: object) => request(app.getHttpServer()).post('/api/v1/admin/entries')
    .set('Cookie', cookie).set('Origin', ORIGIN)
    .send({ title: 'Foto', category: 'gambar', entry_date: '2026-12-27', status: 'publik', ...body }).expect(201);

  it('membuang EXIF dan GPS, menerapkan rotasi, dan mengecilkan gambar', async () => {
    const file = await picture(3000, 1000).jpeg()
      .withExif({ IFD3: { GPSLatitudeRef: 'S', GPSLatitude: '6/1 12/1 0/1' } }).withMetadata({ orientation: 6 }).toBuffer();
    expect((await sharp(file).metadata()).exif).toBeDefined();
    const { body } = await upload(file).expect(201);
    expect(body.data).toMatchObject({ width: 1000, height: 3000, alt: 'Kotak hijau' });
    const res = await request(app.getHttpServer()).get(body.data.url).set('Cookie', cookie).buffer().expect(200);
    const meta = await sharp(res.body).metadata();
    expect(meta).toMatchObject({ format: 'webp', width: 1000 });
    expect(meta.exif).toBeUndefined();
  });

  it('mengirim ukuran kecil yang diminta dengan privasi yang sama', async () => {
    const { body } = await upload(await picture(1200, 600).png().toBuffer()).expect(201);
    const { id, url } = body.data;
    const size = async (query: string) => (await sharp((await request(app.getHttpServer()).get(url + query).set('Cookie', cookie).buffer().expect(200)).body).metadata()).width;
    // Dua permintaan pertama bersamaan tidak boleh saling merusak berkas.
    expect(await Promise.all([size('?w=480'), size('?w=480'), size('?w=960'), size('')])).toEqual([480, 480, 960, 1200]);
    await request(app.getHttpServer()).get(`${url}?w=480`).expect(404);
    await request(app.getHttpServer()).get(`${url}?w=481`).expect(422);
    await publish({ cover_id: id });
    await request(app.getHttpServer()).get(`${url}?w=480`).expect(200);
    const small = (await upload(await picture(100, 50).png().toBuffer()).expect(201)).body.data;
    const res = await request(app.getHttpServer()).get(`${small.url}?w=960`).set('Cookie', cookie).buffer().expect(200);
    expect((await sharp(res.body).metadata()).width).toBe(100);
  });

  it.each([
    ['teks bernama .jpg', Buffer.from('<script>alert(1)</script>')],
    ['SVG', Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="9" height="9"/>')],
    ['SVG yang menyamar jadi PNG', Buffer.from('<PNG:svg xmlns:PNG="http://www.w3.org/2000/svg" width="90" height="90"><PNG:rect width="90" height="90" fill="red"/></PNG:svg>')],
    ['JPEG terpotong', Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0])],
  ])('menolak %s dengan 422', async (_name, file) => {
    const res = await upload(file).expect(422);
    expect(res.body.error.details.file).toBeDefined();
  });

  it('menolak gambar kecil yang membengkak di memori, tapi menerima yang biasa', async () => {
    const png = (width: number, height: number) => sharp({ create: { width, height, channels: 4, background: '#cfe7fb' } }).toColourspace('rgb16').png({ progressive: true }).toBuffer();
    const bomb = await png(5000, 4000);
    expect(bomb.length).toBeLessThan(1024 * 1024);
    await upload(bomb).expect(422);
    await upload(await png(1200, 800)).expect(201);
    const jpeg = (width: number) => picture(width, 5000).withMetadata({ orientation: 6 }).jpeg({ progressive: true }).toBuffer();
    await upload(await jpeg(7500)).expect(422);
    await upload(await jpeg(900)).expect(201);
  });

  it('menolak gambar di atas 40 megapiksel dan berkas di atas 10 MB', async () => {
    await upload(await picture(8000, 5001).png().toBuffer()).expect(422);
    await upload(Buffer.alloc(10 * 1024 * 1024 + 1)).expect(413);
  });

  it('menolak unggahan tanpa sesi', async () => {
    await request(app.getHttpServer()).post('/api/v1/admin/media').set('Origin', ORIGIN).expect(401);
  });

  it('membuka gambar ke publik hanya selama dipakai catatan publik', async () => {
    const { body } = await upload(await picture().png().toBuffer()).expect(201);
    const { id, url } = body.data;
    const open = () => request(app.getHttpServer()).get(url);
    await open().expect(404);
    await publish({ status: 'privat', cover_id: id });
    await open().expect(404);
    const entry = (await publish({ body_md: `![Kotak](${url})` })).body.data;
    expect((await open().expect(200)).get('Cache-Control')).toBe('public, max-age=3600');
    await request(app.getHttpServer()).patch(`/api/v1/admin/entries/${entry.id}`).set('Cookie', cookie).set('Origin', ORIGIN)
      .send({ status: 'privat', updated_at: entry.updated_at }).expect(200);
    await open().expect(404);
  });

  it('memakai gambar sebagai sampul dan menolak sampul yang tidak ada', async () => {
    const { body } = await upload(await picture().png().toBuffer()).expect(201);
    const entry = await publish({ cover_id: body.data.id });
    expect(entry.body.data.cover).toEqual({ id: body.data.id, width: 40, height: 20, alt: 'Kotak hijau' });
    await request(app.getHttpServer()).get(body.data.url).expect(200);
    await request(app.getHttpServer()).post('/api/v1/admin/entries').set('Cookie', cookie).set('Origin', ORIGIN)
      .send({ title: 'x', category: 'gym', entry_date: '2026-12-27', cover_id: '0190c3e2-7b1a-7c4e-9a51-3f2d8e6b1a00' }).expect(422);
  });
});
