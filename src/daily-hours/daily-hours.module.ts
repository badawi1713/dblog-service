import { Controller, Get, Inject, Module } from '@nestjs/common';
import { sql } from 'drizzle-orm';
import { DB, type Database } from '../database/database.module.js';

@Controller('daily-hours')
export class DailyHoursController {
  constructor(@Inject(DB) private readonly db: Database) {}

  /** Tujuh hari terakhir menurut jam WIB. Hari yang catatan ngodingnya disembunyikan atau dihapus ikut kosong di sini. */
  @Get()
  async week() {
    const { rows } = await this.db.execute<{ date: string; coding: number[] | null; screen: number[] | null }>(sql`
      select to_char(day, 'YYYY-MM-DD') as date, h.coding, h.screen
      from generate_series((now() at time zone 'Asia/Jakarta')::date - 6, (now() at time zone 'Asia/Jakarta')::date, interval '1 day') as day
      left join daily_hours h on h.date = day::date and not exists (
        select 1 from entries e
        where e.slug = 'ngoding-' || to_char(day, 'YYYY-MM-DD') and (e.status <> 'publik' or e.deleted_at is not null)
      )
      order by day`);
    return { data: rows };
  }
}

@Module({ controllers: [DailyHoursController] })
export class DailyHoursModule {}
