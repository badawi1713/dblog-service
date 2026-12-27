import { createHash } from 'node:crypto';
import { ConflictException, Inject, Injectable, Logger, NotFoundException, type OnApplicationShutdown, type OnModuleInit } from '@nestjs/common';
import { and, asc, count, desc, eq, isNotNull, isNull, lt, or, sql } from 'drizzle-orm';
import { type AuditContext, AuditService, type Executor } from '../audit/audit.service.js';
import { networkOf } from '../auth/network.js';
import { DetailedException, describeError } from '../common/error.filter.js';
import { DB, type Database } from '../database/database.module.js';
import { auditLogs, boardNotes } from '../database/schema.js';
import type { AdminBoardQuery, NoteInput, Review } from './board.dto.js';

const PER_PAGE = 12;
/** Kalau antreannya penuh, kiriman baru ditolak dulu supaya serangan dari banyak alamat tidak membanjiri database dan admin. */
const MAX_WAITING = 200;
const DAY_MS = 86_400_000;

const notDeleted = isNull(boardNotes.deletedAt);
const columns = {
  id: boardNotes.id, name: boardNotes.name, body: boardNotes.body, color: boardNotes.color, reply: boardNotes.reply,
  by_admin: sql<boolean>`${boardNotes.createdBy} is not null`,
  created_at: boardNotes.createdAt, updated_at: boardNotes.updatedAt, reviewed_at: boardNotes.reviewedAt,
};
const ownColumns = { ...columns, status: boardNotes.status };
const adminColumns = { ...ownColumns, ip: boardNotes.ip, deleted_at: boardNotes.deletedAt };
const contentOf = ({ name, body, color }: { name: string; body: string; color: string }) => ({ name, body, color });

export const hashOwner = (token: string) => createHash('sha256').update(token).digest('hex');
const plainIp = (ip: string | null) => ip?.replace(/^::ffff:(?=\d+\.)/i, '') ?? null;

@Injectable()
export class BoardService implements OnModuleInit, OnApplicationShutdown {
  private readonly logger = new Logger('Papan');
  private timer?: NodeJS.Timeout;

  constructor(@Inject(DB) private readonly db: Database, @Inject(AuditService) private readonly audit: AuditService) {}

  onModuleInit() {
    const run = () => void this.forgetOldAddresses().catch((error: unknown) => this.logger.error(describeError(error)));
    run();
    this.timer = setInterval(run, DAY_MS);
    this.timer.unref();
  }

  onApplicationShutdown() {
    clearInterval(this.timer);
  }

  async listPublic(page: number) {
    const where = and(notDeleted, eq(boardNotes.status, 'tampil'));
    const [data, [total]] = await Promise.all([
      this.db.select(columns).from(boardNotes).where(where).orderBy(desc(boardNotes.createdAt), desc(boardNotes.id)).limit(PER_PAGE).offset((page - 1) * PER_PAGE),
      this.db.select({ n: count() }).from(boardNotes).where(where),
    ]);
    return { data, meta: metaOf(page, total!.n) };
  }

  /** Catatan milik satu browser, termasuk yang belum disetujui. */
  listOwn(owner: string) {
    return this.db.select(ownColumns).from(boardNotes).where(and(notDeleted, eq(boardNotes.ownerHash, owner))).orderBy(desc(boardNotes.createdAt)).limit(20);
  }

  submit(input: NoteInput, owner: string, ctx: AuditContext) {
    return this.db.transaction(async (tx) => {
      const [waiting] = await tx.select({ n: count() }).from(boardNotes).where(and(notDeleted, eq(boardNotes.status, 'menunggu')));
      if (waiting!.n >= MAX_WAITING) throw new DetailedException(429, { body: ['Antrean review lagi penuh. Coba lagi besok, ya.'] });
      const ip = plainIp(ctx.ip);
      const [row] = await tx.insert(boardNotes)
        .values({ ...contentOf(input), ownerHash: owner, ip, network: networkOf(ip) })
        .onConflictDoNothing({ target: [boardNotes.network, boardNotes.postedOn] })
        .returning({ id: boardNotes.id });
      if (!row) throw new DetailedException(429, { body: ['Dari jaringan internetmu sudah ada satu catatan hari ini. Coba lagi besok, ya.'] });
      await this.audit.record(ctx, 'created', { type: 'board_note', id: row.id }, { new: contentOf(input) }, tx);
      return this.own(row.id, owner, tx);
    });
  }

  /** Isi yang berubah harus direview ulang, jadi catatannya turun dulu dari papan. */
  editOwn(id: string, input: NoteInput, owner: string, ctx: AuditContext) {
    return this.db.transaction(async (tx) => {
      const before = await this.own(id, owner, tx, true);
      const next = contentOf(input);
      if (before.name === next.name && before.body === next.body && before.color === next.color) return before;
      await tx.update(boardNotes).set({ ...next, status: 'menunggu', reply: '', reviewedAt: null, reviewedBy: null, updatedAt: sql`clock_timestamp()` }).where(eq(boardNotes.id, id));
      await this.audit.record(ctx, 'updated', { type: 'board_note', id }, { old: contentOf(before), new: next }, tx);
      return this.own(id, owner, tx);
    });
  }

  removeOwn(id: string, owner: string, ctx: AuditContext) {
    return this.db.transaction(async (tx) => {
      const before = await this.own(id, owner, tx, true);
      await tx.update(boardNotes).set({ deletedAt: new Date() }).where(eq(boardNotes.id, id));
      await this.audit.record(ctx, 'deleted', { type: 'board_note', id }, { old: contentOf(before) }, tx);
    });
  }

  async listAdmin({ page, status }: AdminBoardQuery) {
    const where = status === 'dihapus' ? isNotNull(boardNotes.deletedAt) : and(notDeleted, eq(boardNotes.status, status));
    // Yang menunggu paling lama direview duluan.
    const order = status === 'menunggu' ? asc(boardNotes.updatedAt) : desc(boardNotes.createdAt);
    const [data, [totals]] = await Promise.all([
      this.db.select(adminColumns).from(boardNotes).where(where).orderBy(order, desc(boardNotes.id)).limit(PER_PAGE).offset((page - 1) * PER_PAGE),
      this.db.select({
        menunggu: sql<number>`count(*) filter (where ${notDeleted} and ${boardNotes.status} = 'menunggu')::int`,
        tampil: sql<number>`count(*) filter (where ${notDeleted} and ${boardNotes.status} = 'tampil')::int`,
        ditolak: sql<number>`count(*) filter (where ${notDeleted} and ${boardNotes.status} = 'ditolak')::int`,
        dihapus: sql<number>`count(${boardNotes.deletedAt})::int`,
      }).from(boardNotes),
    ]);
    return { data, meta: metaOf(page, totals![status]), counts: totals! };
  }

  createAsAdmin(input: NoteInput, ctx: AuditContext) {
    return this.db.transaction(async (tx) => {
      const [row] = await tx.insert(boardNotes)
        .values({ ...contentOf(input), status: 'tampil', reviewedAt: sql`now()`, reviewedBy: ctx.actorId, createdBy: ctx.actorId })
        .returning({ id: boardNotes.id });
      await this.audit.record(ctx, 'created', { type: 'board_note', id: row!.id }, { new: contentOf(input) }, tx);
      return this.get(row!.id, tx);
    });
  }

  review(id: string, input: Review, ctx: AuditContext) {
    return this.db.transaction(async (tx) => {
      const before = await this.get(id, tx, true);
      if (before.updated_at.getTime() !== new Date(input.updated_at).getTime()) throw new ConflictException();
      const next = { status: input.status, reply: input.reply };
      const waiting = input.status === 'menunggu';
      await tx.update(boardNotes).set({ ...next, reviewedAt: waiting ? null : sql`now()`, reviewedBy: waiting ? null : ctx.actorId }).where(eq(boardNotes.id, id));
      await this.audit.record(ctx, 'reviewed', { type: 'board_note', id }, { old: { status: before.status, reply: before.reply }, new: next }, tx);
      return this.get(id, tx);
    });
  }

  removeAsAdmin(id: string, ctx: AuditContext) {
    return this.db.transaction(async (tx) => {
      const before = await this.get(id, tx, true);
      await tx.update(boardNotes).set({ deletedAt: new Date() }).where(eq(boardNotes.id, id));
      await this.audit.record(ctx, 'deleted', { type: 'board_note', id }, { old: contentOf(before) }, tx);
    });
  }

  /** Rekap semua perubahan satu catatan beserta alamat IP-nya, terlama dulu. */
  history(id: string) {
    return this.db.select({
      id: auditLogs.id, action: auditLogs.action, by_admin: sql<boolean>`${auditLogs.actorId} is not null`,
      ip: sql<string | null>`regexp_replace(${auditLogs.ip}, '^::ffff:', '')`,
      old_values: auditLogs.oldValues, new_values: auditLogs.newValues, created_at: auditLogs.createdAt,
    }).from(auditLogs).where(and(eq(auditLogs.auditableType, 'board_note'), eq(auditLogs.auditableId, id))).orderBy(asc(auditLogs.id)).limit(200);
  }

  /** Alamat IP adalah data pribadi, jadi hanya disimpan selama berguna untuk mencegah spam. */
  async forgetOldAddresses() {
    const old = sql`now() - interval '90 days'`;
    await this.db.update(boardNotes).set({ ip: null, network: null }).where(and(lt(boardNotes.createdAt, old), or(isNotNull(boardNotes.ip), isNotNull(boardNotes.network))));
    await this.db.update(auditLogs).set({ ip: null, userAgent: null })
      .where(and(eq(auditLogs.auditableType, 'board_note'), isNull(auditLogs.actorId), isNotNull(auditLogs.ip), lt(auditLogs.createdAt, old)));
  }

  private async own(id: string, owner: string, tx: Executor, lock = false) {
    const query = tx.select(ownColumns).from(boardNotes).where(and(eq(boardNotes.id, id), eq(boardNotes.ownerHash, owner), notDeleted));
    const [row] = await (lock ? query.for('update') : query);
    if (!row) throw new NotFoundException();
    return row;
  }

  private async get(id: string, tx: Executor, lock = false) {
    const query = tx.select(adminColumns).from(boardNotes).where(and(eq(boardNotes.id, id), notDeleted));
    const [row] = await (lock ? query.for('update') : query);
    if (!row) throw new NotFoundException();
    return row;
  }
}

const metaOf = (page: number, total: number) => ({ current_page: page, per_page: PER_PAGE, total, last_page: Math.max(1, Math.ceil(total / PER_PAGE)) });
