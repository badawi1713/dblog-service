import type { NestExpressApplication } from '@nestjs/platform-express';
import { sql } from 'drizzle-orm';
import request from 'supertest';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { DB, type Database } from '../src/database/database.module.js';
import { resetDatabase } from './admin.js';
import { createApp } from './create-app.js';

let app: NestExpressApplication;
beforeAll(async () => { app = await createApp(); await resetDatabase(app); });
afterAll(() => app.close());

it('mengirim jam satu bulan, tanpa hari yang catatannya disembunyikan', async () => {
  const db = app.get<Database>(DB);
  const full = (minutes: number) => sql`array_fill(${minutes}::smallint, array[24])`;
  await db.execute(sql`insert into daily_hours (date, coding, screen) values ('2026-01-31', ${full(9)}, null), ('2026-02-01', ${full(4)}, ${full(5)}), ('2026-02-14', ${full(1)}, ${full(1)}), ('2026-02-28', ${full(2)}, null), ('2026-03-01', ${full(9)}, null)`);
  await db.execute(sql`insert into entries (title, slug, category_id, entry_date, status)
    select 'Ngoding', 'ngoding-2026-02-14', id, '2026-02-14', 'privat' from categories where slug = 'kode'`);
  const { body } = await request(app.getHttpServer()).get('/api/v1/daily-hours?month=2026-02').expect(200);
  expect(body.data.map((day: { date: string }) => day.date)).toEqual(['2026-02-01', '2026-02-28']);
  expect(body.data[0].screen).toEqual(Array.from({ length: 24 }, () => 5));
  expect(body.data[1].screen).toBeNull();
});

it('menolak bulan yang kosong atau salah bentuk', async () => {
  for (const query of ['', '?month=2026-13', '?month=2026-02-01']) await request(app.getHttpServer()).get(`/api/v1/daily-hours${query}`).expect(422);
});
