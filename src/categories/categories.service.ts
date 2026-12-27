import { ConflictException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { and, asc, count, eq, isNull, ne, sql } from 'drizzle-orm';
import { type AuditContext, AuditService, changesOf, type Executor } from '../audit/audit.service.js';
import { whoOf } from '../audit/who.js';
import { DetailedException } from '../common/error.filter.js';
import { DB, type Database } from '../database/database.module.js';
import { categories, entries } from '../database/schema.js';
import { nextFreeSlug, toSlug } from '../entries/slug.js';
import type { CreateCategory, ReplaceCategory } from './categories.dto.js';

const notDeleted = isNull(categories.deletedAt);
const look = {
  slug: categories.slug,
  name: categories.name,
  icon: categories.icon,
  color: categories.color,
  show_in_gallery: categories.showInGallery,
};
const adminColumns = {
  ...look,
  id: categories.id,
  position: categories.position,
  created_at: categories.createdAt,
  created_by: whoOf(categories.createdBy),
  updated_by: whoOf(categories.updatedBy),
  updated_at: categories.updatedAt,
  entry_count: count(entries.id),
};
const byPosition = [asc(categories.position), asc(categories.name)];

const audited = ({ name, icon, color, position, show_in_gallery }: Record<keyof CreateCategory, unknown>) => ({ name, icon, color, position, show_in_gallery });

@Injectable()
export class CategoriesService {
  constructor(@Inject(DB) private readonly db: Database, @Inject(AuditService) private readonly audit: AuditService) {}

  listPublic() {
    return this.db.select(look).from(categories).where(notDeleted).orderBy(...byPosition).limit(100);
  }

  listAdmin() {
    return this.withCounts(this.db).orderBy(...byPosition).limit(100);
  }

  async get(id: string, tx: Executor = this.db) {
    const [row] = await this.withCounts(tx, id);
    if (!row) throw new NotFoundException();
    return row;
  }

  create(input: CreateCategory, ctx: AuditContext) {
    return this.db.transaction(async (tx) => {
      await this.assertFreeName(input.name, null, tx);
      const slugs = await tx.select({ slug: categories.slug }).from(categories).where(notDeleted);
      const [row] = await tx.insert(categories).values({
        ...this.values(input),
        slug: nextFreeSlug(toSlug(input.name), new Set(slugs.map(({ slug }) => slug))),
        createdBy: ctx.actorId,
        updatedBy: ctx.actorId,
      }).returning({ id: categories.id });
      await this.audit.record(ctx, 'created', { type: 'category', id: row!.id }, { new: { name: input.name } }, tx);
      return this.get(row!.id, tx);
    });
  }

  replace(id: string, input: ReplaceCategory, ctx: AuditContext) {
    return this.db.transaction(async (tx) => {
      await this.assertFreeName(input.name, id, tx);
      await tx.select({ id: categories.id }).from(categories).where(eq(categories.id, id)).for('update');
      const before = await this.get(id, tx);
      if (before.updated_at.getTime() !== new Date(input.updated_at).getTime()) throw new ConflictException();
      await tx.update(categories).set({ ...this.values(input), updatedBy: ctx.actorId }).where(eq(categories.id, id));
      const after = await this.get(id, tx);
      await this.audit.record(ctx, 'updated', { type: 'category', id }, changesOf(audited(before), audited(after)), tx);
      return after;
    });
  }

  remove(id: string, ctx: AuditContext) {
    return this.db.transaction(async (tx) => {
      // Semua kategori dikunci, supaya dua penghapusan serentak tidak bisa menghabiskan semuanya.
      const all = await tx.select({ id: categories.id }).from(categories).where(notDeleted).orderBy(categories.id).for('update');
      const row = await this.get(id, tx);
      if (row.entry_count > 0) throw new DetailedException(422, { delete: [`Masih dipakai ${row.entry_count} catatan. Pindahkan dulu ke kategori lain.`] });
      if (all.length === 1) throw new DetailedException(422, { delete: ['Ini kategori terakhir, dan tiap catatan butuh kategori.'] });
      await tx.update(categories).set({ deletedAt: new Date(), deletedBy: ctx.actorId }).where(eq(categories.id, id));
      await this.audit.record(ctx, 'deleted', { type: 'category', id }, { old: { name: row.name } }, tx);
    });
  }

  /** LEFT JOIN menjaga kategori tanpa catatan tetap muncul, dengan hitungan 0. */
  private withCounts(tx: Executor, id?: string) {
    return tx.select(adminColumns).from(categories)
      .leftJoin(entries, and(eq(entries.categoryId, categories.id), isNull(entries.deletedAt)))
      .where(and(notDeleted, id ? eq(categories.id, id) : undefined))
      .groupBy(categories.id);
  }

  private async assertFreeName(name: string, exceptId: string | null, tx: Executor) {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext('categories.name'))`);
    const [taken] = await tx.select({ id: categories.id }).from(categories)
      .where(and(notDeleted, sql`lower(${categories.name}) = lower(${name})`, exceptId ? ne(categories.id, exceptId) : undefined));
    if (taken) throw new DetailedException(422, { name: ['Kategori dengan nama ini sudah ada.'] });
  }

  private values(input: CreateCategory) {
    return { name: input.name, icon: input.icon, color: input.color, position: input.position, showInGallery: input.show_in_gallery };
  }
}
