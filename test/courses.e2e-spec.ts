import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import { loginAsAdmin, ORIGIN, resetDatabase } from './admin.js';
import { createApp } from './create-app.js';

const MISSING = '0190c3e2-7b1a-7c4e-9a51-3f2d8e6b1a00';

describe('courses', () => {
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
  const add = async (body: object = {}) => (await admin('post', '/courses').send({ name: 'Database Relasional', lessons: 16, ...body }).expect(201)).body.data;
  const note = (course_id: string | null, body: object = {}) =>
    admin('post', '/entries').send({ title: 'Belajar', category: 'gym', entry_date: '2027-01-02', status: 'publik', course_id, ...body });
  const progress = async (id: string) => { const { passed, minutes } = (await admin('get', `/courses/${id}`).expect(200)).body.data; return [passed, minutes]; };

  it('menolak semua endpoint tanpa sesi', async () => {
    const paths: [Method, string][] = [['get', ''], ['post', ''], ['get', `/${MISSING}`], ['put', `/${MISSING}`], ['delete', `/${MISSING}`]];
    for (const [method, path] of paths) await api(method, `/admin/courses${path}`).set('Origin', ORIGIN).expect(401);
  });

  it('menjumlah pertemuan dan waktu, dan tiap catatan menunjukkan progres sampai hari itu', async () => {
    const course = await add();
    expect(course).toMatchObject({ name: 'Database Relasional', lessons: 16, passed: 0, minutes: 0, entry_count: 0, last_studied_on: null });
    // Ditulis tidak urut tanggal, dan satu di antaranya privat.
    await note(course.id, { title: 'Hari kedua', entry_date: '2027-01-05', lessons_passed: 1, minutes_studied: 90 }).expect(201);
    await note(course.id, { title: 'Hari pertama', lessons_passed: 1, minutes_studied: 39 }).expect(201);
    await note(course.id, { title: 'Ulang', entry_date: '2027-01-03', status: 'privat', minutes_studied: 21 }).expect(201);
    expect((await api('get', '/entries/hari-pertama').expect(200)).body.data).toMatchObject({ lessons_passed: 1, minutes_studied: 39, course: { name: 'Database Relasional', lessons: 16, passed: 1, minutes: 39 } });
    expect((await api('get', '/entries/hari-kedua').expect(200)).body.data.course).toMatchObject({ passed: 2, minutes: 150 });
    expect((await api('get', '/entries').expect(200)).body.data[0]).toMatchObject({ title: 'Hari kedua', minutes_studied: 90 });
    expect((await admin('get', '/courses').expect(200)).body.data[0]).toMatchObject({ passed: 2, minutes: 150, entry_count: 3, last_studied_on: '2027-01-05' });
  });

  it('mata kuliah, pertemuan, dan lamanya opsional, tetapi isiannya tidak boleh tanpa mata kuliah', async () => {
    expect((await note(null).expect(201)).body.data).toMatchObject({ course: null, lessons_passed: null, minutes_studied: null });
    const drawing = await add({ name: 'Gambar', lessons: null });
    expect((await note(drawing.id).expect(201)).body.data).toMatchObject({ course: { lessons: null, passed: 0, minutes: 0 }, minutes_studied: null });
    await note(drawing.id, { lessons_passed: 1000 }).expect(201);
    for (const body of [{ minutes_studied: 10 }, { lessons_passed: 1 }]) expect((await note(null, body).expect(422)).body.error.details.course_id).toBeDefined();
    expect((await note(MISSING).expect(422)).body.error.details.course_id).toBeDefined();
    for (const minutes_studied of [0, 1441, 1.5, '30']) expect((await note(drawing.id, { minutes_studied }).expect(422)).body.error.details.minutes_studied).toBeDefined();
    for (const lessons_passed of [0, 1001, 1.5, '1']) expect((await note(drawing.id, { lessons_passed }).expect(422)).body.error.details.lessons_passed).toBeDefined();
  });

  it('menolak pertemuan yang melebihi jumlahnya, juga saat dua catatan disimpan bersamaan', async () => {
    const course = await add({ lessons: 3 });
    const first = (await note(course.id, { lessons_passed: 2 }).expect(201)).body.data;
    expect((await note(course.id, { lessons_passed: 2 }).expect(422)).body.error.details.lessons_passed[0]).toContain('1 pertemuan');
    const both = await Promise.all([note(course.id, { lessons_passed: 1 }), note(course.id, { lessons_passed: 1 })]);
    expect(both.map(({ status }) => status).sort((a, b) => a - b)).toEqual([201, 422]);
    expect((await note(course.id, { lessons_passed: 1 }).expect(422)).body.error.details.lessons_passed[0]).toContain('sudah lulus');
    // Mengulang materi setelah semuanya lulus tetap bisa dicatat waktunya.
    await note(course.id, { minutes_studied: 30 }).expect(201);
    // Catatan yang diedit tidak menghitung pertemuannya sendiri dua kali.
    await admin('patch', `/entries/${first.id}`).send({ lessons_passed: 2, updated_at: first.updated_at }).expect(200);
    await admin('delete', `/entries/${first.id}`).expect(204);
    expect(await progress(course.id)).toEqual([1, 30]);
  });

  it('edit yang tidak menyentuh belajar tidak mengubahnya, dan melepas mata kuliah mengosongkan isiannya', async () => {
    const course = await add();
    const entry = (await note(course.id, { lessons_passed: 1, minutes_studied: 39 }).expect(201)).body.data;
    const renamed = (await admin('patch', `/entries/${entry.id}`).send({ title: 'Judul baru', updated_at: entry.updated_at }).expect(200)).body.data;
    expect(renamed).toMatchObject({ course: { id: course.id }, lessons_passed: 1, minutes_studied: 39 });
    const longer = (await admin('patch', `/entries/${entry.id}`).send({ minutes_studied: 45, updated_at: renamed.updated_at }).expect(200)).body.data;
    expect(longer).toMatchObject({ lessons_passed: 1, minutes_studied: 45 });
    await admin('patch', `/entries/${entry.id}`).send({ course_id: null, minutes_studied: 45, updated_at: longer.updated_at }).expect(422);
    const bare = (await admin('patch', `/entries/${entry.id}`).send({ course_id: null, updated_at: longer.updated_at }).expect(200)).body.data;
    expect(bare).toMatchObject({ course: null, lessons_passed: null, minutes_studied: null });
    expect(await progress(course.id)).toEqual([0, 0]);
  });

  it('menjaga nama kembar, jumlah yang terlalu kecil, perubahan bentrok, dan yang masih dipakai', async () => {
    const course = await add();
    expect((await admin('post', '/courses').send({ name: 'database relasional' }).expect(422)).body.error.details.name).toBeDefined();
    expect((await admin('post', '/courses').send({ name: ' ' }).expect(422)).body.error.details.name).toBeDefined();
    for (const lessons of [0, 1001, 1.5, '16']) expect((await admin('post', '/courses').send({ name: 'x', lessons }).expect(422)).body.error.details.lessons).toBeDefined();
    const entry = (await note(course.id, { lessons_passed: 5 }).expect(201)).body.data;

    const put = (body: object) => admin('put', `/courses/${course.id}`).send({ name: course.name, lessons: 16, updated_at: course.updated_at, ...body });
    expect((await put({ lessons: 4 }).expect(422)).body.error.details.lessons[0]).toContain('5 pertemuan');
    expect((await put({ lessons: null }).expect(200)).body.data).toMatchObject({ lessons: null, passed: 5 });
    await put({ lessons: 20 }).expect(409);

    expect((await admin('delete', `/courses/${course.id}`).expect(422)).body.error.details.delete[0]).toContain('1 catatan');
    await admin('delete', `/entries/${entry.id}`).expect(204);
    await admin('delete', `/courses/${course.id}`).expect(204);
    await admin('get', `/courses/${course.id}`).expect(404);
    await add();
    const activity = (await admin('get', '/activity?type=course').expect(200)).body.data;
    expect(activity.map(({ action }: { action: string }) => action)).toEqual(['created', 'deleted', 'updated', 'created']);
    expect(activity[0].subject).toBe('Database Relasional');
  });
});
