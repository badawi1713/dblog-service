import { ConflictException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { and, asc, eq, gte, isNull, lte, sql } from 'drizzle-orm';
import { type AuditContext, AuditService, changesOf, type Executor } from '../audit/audit.service.js';
import { whoOf } from '../audit/who.js';
import { DB, type Database } from '../database/database.module.js';
import { events } from '../database/schema.js';
import type { CreateEvent, Range, ReplaceEvent } from './events.dto.js';

const notDeleted = isNull(events.deletedAt);
const columns = {
  id: events.id, title: events.title, kind: events.kind, starts_on: events.startsOn, ends_on: events.endsOn,
  start_time: sql<string | null>`to_char(${events.startTime}, 'HH24:MI')`, note: events.note,
};
const adminColumns = { ...columns, created_at: events.createdAt, created_by: whoOf(events.createdBy), updated_by: whoOf(events.updatedBy), updated_at: events.updatedAt };
const byDate = [asc(events.startsOn), sql`${events.startTime} asc nulls first`, asc(events.title)];
/** Acara yang bersinggungan dengan rentang: mulai sebelum rentangnya habis dan selesai setelah rentangnya mulai. */
const within = ({ from, to }: Range) => and(notDeleted, lte(events.startsOn, to), gte(events.endsOn, from));

@Injectable()
export class EventsService {
  constructor(@Inject(DB) private readonly db: Database, @Inject(AuditService) private readonly audit: AuditService) {}

  listPublic(range: Range) {
    return this.db.select(columns).from(events).where(within(range)).orderBy(...byDate).limit(500);
  }

  /** Yang sedang berlangsung ikut dihitung sampai hari terakhirnya, menurut tanggal WIB. */
  upcoming() {
    return this.db.select(columns).from(events)
      .where(and(notDeleted, gte(events.endsOn, sql`(now() at time zone 'Asia/Jakarta')::date`)))
      .orderBy(...byDate).limit(4);
  }

  listAdmin(range: Range) {
    return this.db.select(adminColumns).from(events).where(within(range)).orderBy(...byDate).limit(500);
  }

  async get(id: string, tx: Executor = this.db) {
    const [row] = await tx.select(adminColumns).from(events).where(and(eq(events.id, id), notDeleted));
    if (!row) throw new NotFoundException();
    return row;
  }

  create(input: CreateEvent, ctx: AuditContext) {
    return this.db.transaction(async (tx) => {
      const [row] = await tx.insert(events).values({ ...values(input), createdBy: ctx.actorId, updatedBy: ctx.actorId }).returning({ id: events.id });
      await this.audit.record(ctx, 'created', { type: 'event', id: row!.id }, { new: input }, tx);
      return this.get(row!.id, tx);
    });
  }

  replace(id: string, { updated_at, ...input }: ReplaceEvent, ctx: AuditContext) {
    return this.db.transaction(async (tx) => {
      await tx.select({ id: events.id }).from(events).where(eq(events.id, id)).for('update');
      const { updated_at: current, created_at: _, created_by: _by, updated_by: _to, ...before } = await this.get(id, tx);
      if (current.getTime() !== new Date(updated_at).getTime()) throw new ConflictException();
      await tx.update(events).set({ ...values(input), updatedBy: ctx.actorId }).where(eq(events.id, id));
      await this.audit.record(ctx, 'updated', { type: 'event', id }, changesOf(before, input), tx);
      return this.get(id, tx);
    });
  }

  remove(id: string, ctx: AuditContext) {
    return this.db.transaction(async (tx) => {
      const { updated_at: _, created_at: __, created_by: _by, updated_by: _to, ...before } = await this.get(id, tx);
      await tx.update(events).set({ deletedAt: new Date(), deletedBy: ctx.actorId }).where(eq(events.id, id));
      await this.audit.record(ctx, 'deleted', { type: 'event', id }, { old: before }, tx);
    });
  }
}

const values = (input: CreateEvent) => ({
  title: input.title, kind: input.kind, startsOn: input.starts_on, endsOn: input.ends_on, startTime: input.start_time, note: input.note,
});
