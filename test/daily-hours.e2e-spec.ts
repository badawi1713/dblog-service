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

it('mengirim tujuh hari terakhir, tanpa hari yang catatannya disembunyikan', async () => {
  const db = app.get<Database>(DB);
  const full = (minutes: number) => sql`array_fill(${minutes}::smallint, array[24])`;
  const today = sql`(now() at time zone 'Asia/Jakarta')::date`;
  await db.execute(sql`insert into daily_hours (date, coding, screen) values (${today}, ${full(4)}, ${full(5)}), (${today} - 1, ${full(2)}, null), (${today} - 2, ${full(1)}, ${full(1)}), (${today} - 7, ${full(1)}, ${full(1)})`);
  await db.execute(sql`insert into entries (title, slug, category_id, entry_date, status)
    select 'Ngoding', 'ngoding-' || to_char(${today} - 2, 'YYYY-MM-DD'), id, ${today} - 2, 'privat' from categories where slug = 'kode'`);
  const { body } = await request(app.getHttpServer()).get('/api/v1/daily-hours').expect(200);
  expect(body.data).toHaveLength(7);
  expect(body.data.map((day: { coding: number[] | null }) => day.coding?.[0] ?? null)).toEqual([null, null, null, null, null, 2, 4]);
  expect(body.data[6].screen).toEqual(Array.from({ length: 24 }, () => 5));
  expect(body.data[5].screen).toBeNull();
});
