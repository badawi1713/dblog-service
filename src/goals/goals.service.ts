import { ConflictException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { and, asc, eq, isNull } from 'drizzle-orm';
import { type AuditContext, AuditService, changesOf, type Executor } from '../audit/audit.service.js';
import { whoOf } from '../audit/who.js';
import { DetailedException } from '../common/error.filter.js';
import { DB, type Database } from '../database/database.module.js';
import { goals, MAX_RUPIAH } from '../database/schema.js';
import { assertImage } from '../media/assert-image.js';
import { coverJson } from '../media/cover-json.js';
import type { CreateGoal, ReplaceGoal } from './goals.dto.js';

const notDeleted = isNull(goals.deletedAt);
const publicColumns = {
  id: goals.id,
  name: goals.name,
  note: goals.note,
  price: goals.price,
  saved: goals.saved,
  target_at: goals.targetAt,
  cover: coverJson('"goals"."cover_id"'),
  bought: goals.bought,
};
const columns = {
  ...publicColumns,
  is_public: goals.isPublic,
  created_at: goals.createdAt,
  created_by: whoOf(goals.createdBy),
  updated_by: whoOf(goals.updatedBy),
  updated_at: goals.updatedAt,
};
type Goal = Awaited<ReturnType<GoalsService['get']>>;
const wib = new Intl.DateTimeFormat('id-ID', { dateStyle: 'long', timeStyle: 'short', timeZone: 'Asia/Jakarta' });
const audited = ({ name, note, price, saved, target_at, cover, is_public, bought }: Goal) => ({ name, note, price, saved, target_at: wib.format(target_at), cover_id: cover?.id ?? null, is_public, bought });
const values = ({ name, note, price, saved, target_at, cover_id, is_public, bought }: CreateGoal) => ({ name, note, price, saved, targetAt: new Date(target_at), coverId: cover_id, isPublic: is_public, bought });

@Injectable()
export class GoalsService {
  constructor(@Inject(DB) private readonly db: Database, @Inject(AuditService) private readonly audit: AuditService) {}

  /** Yang paling dekat targetnya di atas, yang sudah terbeli di bawah. */
  listPublic() {
    return this.db.select(publicColumns).from(goals).where(and(notDeleted, eq(goals.isPublic, true))).orderBy(asc(goals.bought), asc(goals.targetAt), asc(goals.id)).limit(20);
  }

  list() {
    return this.db.select(columns).from(goals).where(notDeleted).orderBy(asc(goals.bought), asc(goals.targetAt), asc(goals.id)).limit(200);
  }

  async get(id: string, tx: Executor = this.db) {
    const [row] = await tx.select(columns).from(goals).where(and(notDeleted, eq(goals.id, id)));
    if (!row) throw new NotFoundException();
    return row;
  }

  create(input: CreateGoal, ctx: AuditContext) {
    return this.db.transaction(async (tx) => {
      await assertImage(input.cover_id, 'cover_id', tx);
      const [row] = await tx.insert(goals).values({ ...values(input), createdBy: ctx.actorId, updatedBy: ctx.actorId }).returning({ id: goals.id });
      await this.audit.record(ctx, 'created', { type: 'goal', id: row!.id }, { new: { name: input.name } }, tx);
      return this.get(row!.id, tx);
    });
  }

  replace(id: string, input: ReplaceGoal, ctx: AuditContext) {
    return this.db.transaction(async (tx) => {
      await assertImage(input.cover_id, 'cover_id', tx);
      const before = await this.lock(id, tx);
      if (before.updated_at.getTime() !== new Date(input.updated_at).getTime()) throw new ConflictException();
      return this.write(before, values(input), ctx, tx);
    });
  }

  /** Ditambahkan ke angka terbaru di database, jadi dua penambahan yang bersamaan sama-sama terhitung. */
  addSavings(id: string, amount: number, ctx: AuditContext) {
    return this.db.transaction(async (tx) => {
      const before = await this.lock(id, tx);
      if (before.saved + amount > MAX_RUPIAH) throw new DetailedException(422, { amount: ['Total tabungannya maksimal Rp1 triliun.'] });
      return this.write(before, { saved: before.saved + amount }, ctx, tx);
    });
  }

  remove(id: string, ctx: AuditContext) {
    return this.db.transaction(async (tx) => {
      const row = await this.lock(id, tx);
      await tx.update(goals).set({ deletedAt: new Date(), deletedBy: ctx.actorId }).where(eq(goals.id, id));
      await this.audit.record(ctx, 'deleted', { type: 'goal', id }, { old: { name: row.name } }, tx);
    });
  }

  private async write(before: Goal, change: Partial<ReturnType<typeof values>>, ctx: AuditContext, tx: Executor) {
    await tx.update(goals).set({ ...change, updatedBy: ctx.actorId }).where(eq(goals.id, before.id));
    const after = await this.get(before.id, tx);
    await this.audit.record(ctx, 'updated', { type: 'goal', id: before.id }, changesOf(audited(before), audited(after)), tx);
    return after;
  }

  private async lock(id: string, tx: Executor) {
    await tx.select({ id: goals.id }).from(goals).where(eq(goals.id, id)).for('update');
    return this.get(id, tx);
  }
}
