import { ConflictException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { and, asc, desc, eq, isNull, sql } from 'drizzle-orm';
import { type AuditContext, AuditService, changesOf, type Executor } from '../audit/audit.service.js';
import { whoOf } from '../audit/who.js';
import { DetailedException } from '../common/error.filter.js';
import { DB, type Database } from '../database/database.module.js';
import { goalSavings, goals, MAX_RUPIAH } from '../database/schema.js';
import { assertImage } from '../media/assert-image.js';
import { coverJson } from '../media/cover-json.js';
import type { AddSavings, CreateGoal, ReplaceGoal } from './goals.dto.js';

const notDeleted = isNull(goals.deletedAt);
/** Lewat subquery, supaya target yang belum pernah ditabung tetap muncul dengan angka 0. */
const deposits = (value: string) => sql.raw(`(select ${value} from goal_savings s where s.goal_id = "goals"."id" and s.deleted_at is null)`);
const publicColumns = {
  id: goals.id,
  name: goals.name,
  note: goals.note,
  url: goals.url,
  price: goals.price,
  saved: sql<number>`${goals.saved} + ${deposits('coalesce(sum(s.amount), 0)')}`.mapWith(Number),
  deposits: sql<number>`${deposits('count(*)::int')}`,
  last_saved_on: sql<string | null>`${deposits('max(s.saved_on)::text')}`,
  target_at: goals.targetAt,
  cover: coverJson('"goals"."cover_id"'),
  bought: goals.bought,
};
const columns = {
  ...publicColumns,
  opening: goals.saved,
  is_public: goals.isPublic,
  created_at: goals.createdAt,
  created_by: whoOf(goals.createdBy),
  updated_by: whoOf(goals.updatedBy),
  updated_at: goals.updatedAt,
};
type Goal = Awaited<ReturnType<GoalsService['get']>>;
const wib = new Intl.DateTimeFormat('id-ID', { dateStyle: 'long', timeStyle: 'short', timeZone: 'Asia/Jakarta' });
const audited = ({ name, note, url, price, saved, target_at, cover, is_public, bought }: Goal) => ({ name, note, url, price, saved, target_at: wib.format(target_at), cover_id: cover?.id ?? null, is_public, bought });
const values = ({ name, note, url, price, opening, target_at, cover_id, is_public, bought }: CreateGoal) => ({ name, note, url, price, saved: opening, targetAt: new Date(target_at), coverId: cover_id, isPublic: is_public, bought });

@Injectable()
export class GoalsService {
  constructor(@Inject(DB) private readonly db: Database, @Inject(AuditService) private readonly audit: AuditService) {}

  /** Yang paling dekat targetnya di atas, yang sudah terbeli di bawah. */
  listPublic() {
    return this.db.select(publicColumns).from(goals).where(and(notDeleted, eq(goals.isPublic, true))).orderBy(asc(goals.bought), asc(goals.targetAt), asc(goals.id)).limit(20);
  }

  async getPublic(id: string) {
    const [row] = await this.db.select(publicColumns).from(goals).where(and(notDeleted, eq(goals.isPublic, true), eq(goals.id, id)));
    if (!row) throw new NotFoundException();
    return row;
  }

  list() {
    return this.db.select(columns).from(goals).where(notDeleted).orderBy(asc(goals.bought), asc(goals.targetAt), asc(goals.id)).limit(200);
  }

  async get(id: string, tx: Executor = this.db) {
    const [row] = await tx.select(columns).from(goals).where(and(notDeleted, eq(goals.id, id)));
    if (!row) throw new NotFoundException();
    const savings = await tx.select({ id: goalSavings.id, amount: goalSavings.amount, saved_on: goalSavings.savedOn, created_at: goalSavings.createdAt }).from(goalSavings)
      .where(and(eq(goalSavings.goalId, id), isNull(goalSavings.deletedAt))).orderBy(desc(goalSavings.savedOn), desc(goalSavings.id)).limit(500);
    return { ...row, savings };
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
      this.assertTotal(before.saved - before.opening + input.opening, 'opening');
      await tx.update(goals).set({ ...values(input), updatedBy: ctx.actorId }).where(eq(goals.id, id));
      return this.changed(before, ctx, tx);
    });
  }

  /** Targetnya dikunci dulu, jadi dua penambahan yang bersamaan sama-sama terhitung di batas totalnya. */
  addSavings(id: string, { amount, saved_on }: AddSavings, ctx: AuditContext) {
    return this.db.transaction(async (tx) => {
      const before = await this.lock(id, tx);
      this.assertTotal(before.saved + amount, 'amount');
      await tx.insert(goalSavings).values({ goalId: id, amount, savedOn: saved_on, createdBy: ctx.actorId, updatedBy: ctx.actorId });
      return this.changed(before, ctx, tx);
    });
  }

  removeSavings(id: string, savingsId: string, ctx: AuditContext) {
    return this.db.transaction(async (tx) => {
      const before = await this.lock(id, tx);
      const gone = await tx.update(goalSavings).set({ deletedAt: new Date(), deletedBy: ctx.actorId })
        .where(and(eq(goalSavings.id, savingsId), eq(goalSavings.goalId, id), isNull(goalSavings.deletedAt))).returning({ id: goalSavings.id });
      if (gone.length === 0) throw new NotFoundException();
      return this.changed(before, ctx, tx);
    });
  }

  remove(id: string, ctx: AuditContext) {
    return this.db.transaction(async (tx) => {
      const row = await this.lock(id, tx);
      await tx.update(goals).set({ deletedAt: new Date(), deletedBy: ctx.actorId }).where(eq(goals.id, id));
      await this.audit.record(ctx, 'deleted', { type: 'goal', id }, { old: { name: row.name } }, tx);
    });
  }

  private async changed(before: Goal, ctx: AuditContext, tx: Executor) {
    const after = await this.get(before.id, tx);
    await this.audit.record(ctx, 'updated', { type: 'goal', id: before.id }, changesOf(audited(before), audited(after)), tx);
    return after;
  }

  private assertTotal(total: number, field: string) {
    if (total > MAX_RUPIAH) throw new DetailedException(422, { [field]: ['Total tabungannya maksimal Rp1 triliun.'] });
  }

  private async lock(id: string, tx: Executor) {
    await tx.select({ id: goals.id }).from(goals).where(eq(goals.id, id)).for('update');
    return this.get(id, tx);
  }
}
