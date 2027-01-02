import { ConflictException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { and, count, eq, isNull, max, ne, sql } from 'drizzle-orm';
import { type AuditContext, AuditService, changesOf, type Executor } from '../audit/audit.service.js';
import { whoOf } from '../audit/who.js';
import { DetailedException } from '../common/error.filter.js';
import { DB, type Database } from '../database/database.module.js';
import { courses, entries } from '../database/schema.js';
import type { CreateCourse, ReplaceCourse } from './courses.dto.js';

const notDeleted = isNull(courses.deletedAt);
const columns = {
  id: courses.id,
  name: courses.name,
  lessons: courses.lessons,
  /** Total dari semua catatan mata kuliah ini. */
  passed: sql<number>`coalesce(sum(${entries.lessonsPassed}), 0)::int`,
  minutes: sql<number>`coalesce(sum(${entries.minutesStudied}), 0)::int`,
  entry_count: count(entries.id),
  last_studied_on: max(entries.entryDate),
  created_at: courses.createdAt,
  created_by: whoOf(courses.createdBy),
  updated_by: whoOf(courses.updatedBy),
  updated_at: courses.updatedAt,
};
const audited = ({ name, lessons }: { name: string; lessons: number | null }) => ({ name, lessons });

@Injectable()
export class CoursesService {
  constructor(@Inject(DB) private readonly db: Database, @Inject(AuditService) private readonly audit: AuditService) {}

  /** Yang terakhir dipelajari di atas. Yang belum pernah dipelajari memakai tanggal dibuatnya. */
  list() {
    return this.withProgress(this.db)
      .orderBy(sql`coalesce(max(${entries.entryDate}), (${courses.createdAt} at time zone 'Asia/Jakarta')::date) desc`, sql`${courses.createdAt} desc`).limit(200);
  }

  async get(id: string, tx: Executor = this.db) {
    const [row] = await this.withProgress(tx, id);
    if (!row) throw new NotFoundException();
    return row;
  }

  create(input: CreateCourse, ctx: AuditContext) {
    return this.db.transaction(async (tx) => {
      await this.assertFreeName(input.name, null, tx);
      const [row] = await tx.insert(courses).values({ ...input, createdBy: ctx.actorId, updatedBy: ctx.actorId }).returning({ id: courses.id });
      await this.audit.record(ctx, 'created', { type: 'course', id: row!.id }, { new: { name: input.name } }, tx);
      return this.get(row!.id, tx);
    });
  }

  replace(id: string, { name, lessons, updated_at }: ReplaceCourse, ctx: AuditContext) {
    return this.db.transaction(async (tx) => {
      await this.assertFreeName(name, id, tx);
      const before = await this.lock(id, tx);
      if (before.updated_at.getTime() !== new Date(updated_at).getTime()) throw new ConflictException();
      if (lessons !== null && lessons < before.passed) throw new DetailedException(422, { lessons: [`Yang sudah lulus ${before.passed} pertemuan, jadi minimal segitu.`] });
      await tx.update(courses).set({ name, lessons, updatedBy: ctx.actorId }).where(eq(courses.id, id));
      const after = await this.get(id, tx);
      await this.audit.record(ctx, 'updated', { type: 'course', id }, changesOf(audited(before), audited(after)), tx);
      return after;
    });
  }

  remove(id: string, ctx: AuditContext) {
    return this.db.transaction(async (tx) => {
      const row = await this.lock(id, tx);
      if (row.entry_count > 0) throw new DetailedException(422, { delete: [`Masih dipakai ${row.entry_count} catatan. Ganti mata kuliah di catatan itu dulu.`] });
      await tx.update(courses).set({ deletedAt: new Date(), deletedBy: ctx.actorId }).where(eq(courses.id, id));
      await this.audit.record(ctx, 'deleted', { type: 'course', id }, { old: { name: row.name } }, tx);
    });
  }

  /** Kunci yang sama dipakai saat catatan menyimpan pertemuannya, jadi jumlahnya tidak berubah di tengah pemeriksaan. */
  private async lock(id: string, tx: Executor) {
    await tx.select({ id: courses.id }).from(courses).where(eq(courses.id, id)).for('update');
    return this.get(id, tx);
  }

  /** LEFT JOIN menjaga mata kuliah yang belum punya catatan tetap muncul, dengan progres 0. */
  private withProgress(tx: Executor, id?: string) {
    return tx.select(columns).from(courses)
      .leftJoin(entries, and(eq(entries.courseId, courses.id), isNull(entries.deletedAt)))
      .where(and(notDeleted, id ? eq(courses.id, id) : undefined))
      .groupBy(courses.id).$dynamic();
  }

  private async assertFreeName(name: string, exceptId: string | null, tx: Executor) {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext('courses.name'))`);
    const [taken] = await tx.select({ id: courses.id }).from(courses)
      .where(and(notDeleted, sql`lower(${courses.name}) = lower(${name})`, exceptId ? ne(courses.id, exceptId) : undefined));
    if (taken) throw new DetailedException(422, { name: ['Mata kuliah dengan nama ini sudah ada.'] });
  }
}
