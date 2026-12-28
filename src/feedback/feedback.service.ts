import { createHmac } from 'node:crypto';
import { Inject, Injectable, Logger, NotFoundException, type OnApplicationShutdown, type OnModuleInit } from '@nestjs/common';
import { and, asc, count, desc, eq, isNotNull, isNull, lt, sql } from 'drizzle-orm';
import { type AuditContext, AuditService } from '../audit/audit.service.js';
import { networkOf } from '../auth/network.js';
import { DetailedException, describeError } from '../common/error.filter.js';
import { ENV, type Env } from '../config/env.js';
import { DB, type Database } from '../database/database.module.js';
import { feedback } from '../database/schema.js';
import type { FeedbackInput, FeedbackQuery } from './feedback.dto.js';

const PER_PAGE = 20;
/** Kalau yang belum dibaca sudah sebanyak ini, kiriman baru ditolak dulu supaya serangan dari banyak alamat tidak membanjiri database. */
const MAX_UNREAD = 200;
const HOUR_MS = 3_600_000;

const notDeleted = isNull(feedback.deletedAt);
const columns = { id: feedback.id, body: feedback.body, read_at: feedback.readAt, created_at: feedback.createdAt };

@Injectable()
export class FeedbackService implements OnModuleInit, OnApplicationShutdown {
  private readonly logger = new Logger('Saran');
  private timer?: NodeJS.Timeout;

  constructor(@Inject(DB) private readonly db: Database, @Inject(AuditService) private readonly audit: AuditService, @Inject(ENV) private readonly env: Env) {}

  onModuleInit() {
    const run = () => void this.forgetSenders().catch((error: unknown) => this.logger.error(describeError(error)));
    run();
    this.timer = setInterval(run, HOUR_MS);
    this.timer.unref();
  }

  onApplicationShutdown() {
    clearInterval(this.timer);
  }

  /** Pengirimnya dijanjikan anonim, jadi alamat IP dan browsernya tidak ditulis ke tabel ini maupun ke log aktivitas. */
  async submit({ body }: FeedbackInput, ip: string | null) {
    const [unread] = await this.db.select({ n: count() }).from(feedback).where(and(notDeleted, isNull(feedback.readAt)));
    if (unread!.n >= MAX_UNREAD) throw limited('Kotak sarannya lagi penuh. Coba lagi besok, ya.');
    await this.db.transaction(async (tx) => {
      const [row] = await tx.insert(feedback).values({ body, sender: this.senderOf(ip) }).onConflictDoNothing({ target: feedback.sender }).returning({ id: feedback.id });
      if (!row) throw limited('Dari jaringan internetmu sudah ada satu pesan hari ini. Coba lagi besok, ya.');
      await this.audit.record({ actorId: null, ip: null, userAgent: null, requestId: null }, 'created', { type: 'feedback', id: row.id }, {}, tx);
    });
  }

  async list({ status, page }: FeedbackQuery) {
    const where = and(notDeleted, status === 'baru' ? isNull(feedback.readAt) : isNotNull(feedback.readAt));
    const [data, [counts]] = await Promise.all([
      // Yang belum dibaca urut dari yang paling lama menunggu.
      this.db.select(columns).from(feedback).where(where).orderBy(status === 'baru' ? asc(feedback.createdAt) : desc(feedback.createdAt), desc(feedback.id)).limit(PER_PAGE).offset((page - 1) * PER_PAGE),
      this.db.select({
        baru: sql<number>`count(*) filter (where ${feedback.readAt} is null)::int`,
        dibaca: sql<number>`count(${feedback.readAt})::int`,
      }).from(feedback).where(notDeleted),
    ]);
    const total = counts![status];
    return { data, meta: { current_page: page, per_page: PER_PAGE, total, last_page: Math.max(1, Math.ceil(total / PER_PAGE)) }, counts: counts! };
  }

  mark(id: string, read: boolean, ctx: AuditContext) {
    return this.change(id, { readAt: read ? new Date() : null, readBy: read ? ctx.actorId : null }, 'updated', { new: { read } }, ctx);
  }

  remove(id: string, ctx: AuditContext) {
    return this.change(id, { deletedAt: new Date(), deletedBy: ctx.actorId }, 'deleted', {}, ctx);
  }

  /** Setelah harinya lewat, kode pengirim tidak dibutuhkan lagi. */
  async forgetSenders() {
    await this.db.update(feedback).set({ sender: null }).where(and(isNotNull(feedback.sender), lt(feedback.createdAt, sql`now() - interval '1 day'`)));
  }

  private change(id: string, values: Partial<typeof feedback.$inferInsert>, action: string, log: { new?: object }, ctx: AuditContext) {
    return this.db.transaction(async (tx) => {
      const [row] = await tx.update(feedback).set(values).where(and(eq(feedback.id, id), notDeleted)).returning(columns);
      if (!row) throw new NotFoundException();
      await this.audit.record(ctx, action, { type: 'feedback', id }, log, tx);
      return row;
    });
  }

  /** Sama untuk satu jaringan dalam satu hari WIB, dan tidak bisa dibalik jadi alamat IP tanpa kunci server. */
  private senderOf(ip: string | null): string {
    const day = new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Jakarta' });
    return createHmac('sha256', this.env.TOTP_ENCRYPTION_KEY).update(`saran:${day}:${networkOf(ip)}`).digest('base64url');
  }
}

const limited = (message: string) => new DetailedException(429, { body: [message] });
