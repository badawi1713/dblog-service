import { Controller, Get, Inject, Module, Query } from '@nestjs/common';
import { sql } from 'drizzle-orm';
import { z } from 'zod';
import { ZodPipe } from '../common/zod.pipe.js';
import { DB, type Database } from '../database/database.module.js';

const monthSchema = z.object({ month: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'Tulis bulan sebagai YYYY-MM.') });

/** Syarat untuk daily_hours h: jam dari hari yang catatan ngodingnya disembunyikan atau dihapus tidak boleh ikut. */
export const visibleHours = sql`not exists (
  select 1 from entries e
  where e.slug = 'ngoding-' || to_char(h.date, 'YYYY-MM-DD') and (e.status <> 'publik' or e.deleted_at is not null)
)`;

@Controller('daily-hours')
export class DailyHoursController {
  constructor(@Inject(DB) private readonly db: Database) {}

  /** Hari yang punya jam dalam satu bulan. Hari yang catatan ngodingnya disembunyikan atau dihapus tidak ikut. */
  @Get()
  async month(@Query(new ZodPipe(monthSchema)) { month }: z.infer<typeof monthSchema>) {
    const first = `${month}-01`;
    const { rows } = await this.db.execute<{ date: string; coding: number[] | null; screen: number[] | null }>(sql`
      select to_char(h.date, 'YYYY-MM-DD') as date, h.coding, h.screen
      from daily_hours h
      where h.date >= ${first}::date and h.date < ${first}::date + interval '1 month' and ${visibleHours}
      order by h.date`);
    return { data: rows };
  }
}

@Module({ controllers: [DailyHoursController] })
export class DailyHoursModule {}
