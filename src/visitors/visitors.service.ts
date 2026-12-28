import { Inject, Injectable, Logger } from '@nestjs/common';
import { Client } from 'pg';
import { ENV, type Env } from '../config/env.js';

export interface VisitorStats { today: number; total: number; since: string; days: { date: string; count: number }[] }

const MINUTE = 60_000;
const FRESH = 5 * MINUTE;
const RETRY = MINUTE;
/** Lebih tua dari ini, angka "hari ini" bisa salah hari, jadi tidak ditampilkan. */
const EXPIRED = 60 * MINUTE;

/** Satu orang dihitung sekali per hari. Hari sebelum pencatatan dimulai tidak ikut, supaya tidak terbaca sebagai nol pengunjung. */
const DAYS = `
  select to_char(day, 'YYYY-MM-DD') as date, count(distinct e.session_id)::int as count
  from generate_series(greatest((now() at time zone 'Asia/Jakarta')::date - 6, $2::date)::timestamp, (now() at time zone 'Asia/Jakarta')::date::timestamp, interval '1 day') as day
  left join website_event e on e.website_id = $1 and e.event_type = 1
    and e.created_at >= day at time zone 'Asia/Jakarta' and e.created_at < (day + interval '1 day') at time zone 'Asia/Jakarta'
  group by day order by day`;
const TOTAL = `
  select count(distinct session_id)::int as total, to_char(min(created_at) at time zone 'Asia/Jakarta', 'YYYY-MM-DD') as since
  from website_event where website_id = $1 and event_type = 1`;

/** Membaca database Umami langsung, jadi dashboard-nya tetap tertutup. Yang keluar hanya jumlah. */
@Injectable()
export class VisitorsService {
  private readonly logger = new Logger(VisitorsService.name);
  private saved: { stats: VisitorStats | null; at: number } | null = null;
  private nextTry = 0;
  private pending: Promise<void> | null = null;

  constructor(@Inject(ENV) private readonly env: Pick<Env, 'UMAMI_DATABASE_URL' | 'UMAMI_WEBSITE_ID'>) {}

  /** Pengunjung yang datang bersamaan berbagi satu hitungan. Null kalau Umami belum dipasang atau belum ada datanya. */
  async stats(): Promise<VisitorStats | null> {
    const { UMAMI_DATABASE_URL: url, UMAMI_WEBSITE_ID: website } = this.env;
    if (!url || !website) return null;
    if (Date.now() >= this.nextTry) await (this.pending ??= this.refresh(url, website).finally(() => { this.pending = null; }));
    return this.saved && Date.now() - this.saved.at < EXPIRED ? this.saved.stats : null;
  }

  private async refresh(connectionString: string, website: string) {
    const client = new Client({ connectionString, connectionTimeoutMillis: 2000, query_timeout: 2500, statement_timeout: 2000 });
    client.on('error', () => {});
    try {
      await client.connect();
      await client.query('begin read only');
      const { total, since } = (await client.query<{ total: number; since: string | null }>(TOTAL, [website])).rows[0]!;
      const days = since ? (await client.query<{ date: string; count: number }>(DAYS, [website, since])).rows : [];
      this.saved = { at: Date.now(), stats: since ? { today: days.at(-1)?.count ?? 0, total, since, days } : null };
      this.nextTry = Date.now() + FRESH;
    } catch (error) {
      this.nextTry = Date.now() + RETRY;
      this.logger.warn(`Jumlah pengunjung tidak bisa dibaca: ${error instanceof Error ? error.name : 'galat'}`);
    } finally {
      await client.end().catch(() => {});
    }
  }
}
