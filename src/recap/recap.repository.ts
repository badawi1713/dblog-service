import { Inject, Injectable } from '@nestjs/common';
import { sql } from 'drizzle-orm';
import { visibleHours } from '../daily-hours/daily-hours.module.js';
import { DB, type Database } from '../database/database.module.js';

/** Semua query rekap. Rentang tanggalnya ditulis sebagai >= dan <, supaya indeks entry_date terpakai. */
@Injectable()
export class RecapRepository {
  constructor(@Inject(DB) private readonly db: Database) {}

  private entriesIn(year: number) {
    return sql`e.status = 'publik' and e.deleted_at is null and e.entry_date >= make_date(${year}::int, 1, 1) and e.entry_date < make_date(${year}::int + 1, 1, 1)`;
  }

  private hoursIn(year: number) {
    return sql`h.date >= make_date(${year}::int, 1, 1) and h.date < make_date(${year}::int + 1, 1, 1) and ${visibleHours}`;
  }

  async years() {
    const { rows } = await this.db.execute<{ year: number }>(sql`
      select distinct extract(year from entry_date)::int as year from entries where status = 'publik' and deleted_at is null order by year desc`);
    return rows.map(({ year }) => year);
  }

  async categories(year: number) {
    const { rows } = await this.db.execute<{ slug: string; name: string; icon: string; color: string; count: number }>(sql`
      select c.slug, c.name, c.icon, c.color, count(*)::int as count
      from entries e join categories c on c.id = e.category_id
      where ${this.entriesIn(year)} group by c.id order by count desc, c.position`);
    return rows;
  }

  /** array_agg mengumpulkan kategori tiap tanggal menjadi satu baris. */
  async days(year: number) {
    const { rows } = await this.db.execute<{ date: string; categories: string[] }>(sql`
      select to_char(e.entry_date, 'YYYY-MM-DD') as date, array_agg(distinct c.slug) as categories
      from entries e join categories c on c.id = e.category_id
      where ${this.entriesIn(year)} group by e.entry_date order by e.entry_date`);
    return rows;
  }

  /**
   * Deretan hari terpanjang tanpa bolong ("gaps and islands"). Tanggal dikurangi nomor barisnya menghasilkan
   * angka yang sama selama harinya berurutan, jadi angka itu bisa dipakai sebagai kelompok.
   */
  async longestStreak(year: number) {
    const { rows } = await this.db.execute<{ days: number; from: string; to: string }>(sql`
      with days as (select distinct e.entry_date as day from entries e where ${this.entriesIn(year)}),
      islands as (select day, day - (row_number() over (order by day))::int as island from days)
      select count(*)::int as days, to_char(min(day), 'YYYY-MM-DD') as from, to_char(max(day), 'YYYY-MM-DD') as to
      from islands group by island order by days desc, max(day) desc limit 1`);
    return rows[0] ?? null;
  }

  /** WITH ORDINALITY memberi nomor ke tiap isi array, jadi menitnya bisa dijumlah per jam. */
  async codingByHour(year: number) {
    const { rows } = await this.db.execute<{ minutes: number }>(sql`
      select coalesce(sum(m.minutes), 0)::int as minutes
      from daily_hours h cross join lateral unnest(h.coding) with ordinality as m(minutes, hour)
      where ${this.hoursIn(year)} group by m.hour order by m.hour`);
    return rows.map(({ minutes }) => minutes);
  }

  async busiestCodingDay(year: number) {
    const { rows } = await this.db.execute<{ date: string; minutes: number }>(sql`
      select to_char(h.date, 'YYYY-MM-DD') as date, sum(m.minutes)::int as minutes
      from daily_hours h cross join lateral unnest(h.coding) as m(minutes)
      where ${this.hoursIn(year)} group by h.date having sum(m.minutes) > 0 order by minutes desc, h.date desc limit 1`);
    return rows[0] ?? null;
  }

  async gym(year: number) {
    const { rows } = await this.db.execute<{ body: string; calories: number | null }>(sql`
      select e.body_md as body, e.calories from entries e join categories c on c.id = e.category_id
      where ${this.entriesIn(year)} and c.slug = 'gym'`);
    return rows;
  }

  /**
   * Satu foto per bulan. DISTINCT ON menyimpan baris pertama tiap bulan menurut ORDER BY:
   * kategori yang paling jarang dulu, supaya fotonya beragam, lalu tanggal terbaru.
   */
  async photos(year: number) {
    const { rows } = await this.db.execute<{ id: string; slug: string; title: string; entry_date: string; cover: { id: string; width: number; height: number; alt: string } }>(sql`
      with own as (select e.*, count(*) over (partition by e.category_id) as in_category from entries e where ${this.entriesIn(year)})
      select distinct on (date_trunc('month', own.entry_date)) own.id, own.slug, own.title, to_char(own.entry_date, 'YYYY-MM-DD') as entry_date,
        json_build_object('id', m.id, 'width', m.width, 'height', m.height, 'alt', m.alt) as cover
      from own join media m on m.id = own.cover_id and m.deleted_at is null
      order by date_trunc('month', own.entry_date), own.in_category, own.entry_date desc, own.number desc`);
    return rows;
  }
}
