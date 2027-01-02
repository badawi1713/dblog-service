import { ConflictException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { and, eq, isNull } from 'drizzle-orm';
import { type AuditContext, AuditService, changesOf, type Executor } from '../audit/audit.service.js';
import { forPublic } from '../audit/who.js';
import { DetailedException } from '../common/error.filter.js';
import { reserveBookPages } from '../books/book-pages.js';
import { reserveLessons } from '../courses/course-lessons.js';
import { DB, type Database } from '../database/database.module.js';
import { categories, entries } from '../database/schema.js';
import { assertImage } from '../media/assert-image.js';
import type { AdminListQuery, CreateEntry, PublicListQuery, UpdateEntry } from './entries.dto.js';
import { EntriesRepository, type ListFilter } from './entries.repository.js';
import { nextFreeSlug, slugify } from './slug.js';

type Entry = NonNullable<Awaited<ReturnType<EntriesRepository['findById']>>>;
const audited = ({ title, slug, excerpt, category, status, entry_date, entry_time, calories, tags, cover, body_md, book, pages_read, minutes_read, course, lessons_passed, minutes_studied }: Entry) => ({
  title, slug, excerpt, category: category.name, status, entry_date, entry_time, calories, tags: tags.map(({ name }) => name), cover_id: cover?.id ?? null, body_md, book: book?.title ?? null, pages_read, minutes_read, course: course?.name ?? null, lessons_passed, minutes_studied,
});

@Injectable()
export class EntriesService {
  constructor(
    @Inject(DB) private readonly db: Database,
    @Inject(EntriesRepository) private readonly repo: EntriesRepository,
    @Inject(AuditService) private readonly audit: AuditService,
  ) {}

  async listPublic(query: PublicListQuery) {
    const { data, meta } = await this.paginate({ ...query, status: 'publik' });
    return { data: data.map(forPublic), meta };
  }

  listAdmin(query: AdminListQuery) {
    return this.paginate(query);
  }

  async getPublic(slug: string) {
    return forPublic(this.found(await this.repo.findPublicBySlug(slug)));
  }

  async onThisDay(date: string) {
    return (await this.repo.onThisDay(date)).map(forPublic);
  }

  async getAdmin(id: string) {
    return this.found(await this.repo.findById(id));
  }

  create(input: CreateEntry, ctx: AuditContext) {
    return this.db.transaction(async (tx) => {
      await assertImage(input.cover_id, 'cover_id', tx);
      await reserveBookPages(input, null, tx);
      await reserveLessons(input, null, tx);
      const [row] = await tx.insert(entries).values({
        title: input.title,
        slug: await this.pickSlug(input.slug, input.title, null, tx),
        excerpt: input.excerpt,
        bodyMd: input.body_md,
        categoryId: await this.categoryId(input.category, tx),
        status: input.status,
        entryDate: input.entry_date,
        entryTime: input.entry_time,
        calories: input.calories,
        bookId: input.book_id,
        pagesRead: input.pages_read,
        minutesRead: input.minutes_read,
        courseId: input.course_id,
        lessonsPassed: input.lessons_passed,
        minutesStudied: input.minutes_studied,
        publishedAt: input.status === 'publik' ? new Date() : null,
        coverId: input.cover_id,
        createdBy: ctx.actorId,
        updatedBy: ctx.actorId,
      }).returning({ id: entries.id });
      await this.repo.setTags(row!.id, input.tags, tx);
      const saved = this.found(await this.repo.findById(row!.id, tx));
      await this.audit.record(ctx, 'created', { type: 'entry', id: saved.id }, { new: { title: saved.title, status: saved.status } }, tx);
      return saved;
    });
  }

  update(id: string, input: UpdateEntry, ctx: AuditContext) {
    return this.db.transaction(async (tx) => {
      // FOR UPDATE menahan baris ini sampai transaksi selesai, jadi pemeriksaan versi di bawah tidak bisa didahului.
      await tx.select({ id: entries.id }).from(entries).where(eq(entries.id, id)).for('update');
      const before = this.found(await this.repo.findById(id, tx));
      if (before.updated_at.getTime() !== new Date(input.updated_at).getTime()) throw new ConflictException();
      if (input.cover_id !== undefined) await assertImage(input.cover_id, 'cover_id', tx);
      if (input.book_id !== undefined || input.pages_read !== undefined || input.minutes_read !== undefined) {
        await reserveBookPages({ book_id: input.book_id === undefined ? before.book?.id ?? null : input.book_id, pages_read: input.pages_read === undefined ? before.pages_read : input.pages_read, minutes_read: input.minutes_read ?? null }, id, tx);
      }

      // Lama dan pertemuan milik mata kuliahnya, jadi ikut kosong saat mata kuliahnya dilepas.
      const kept = input.course_id === null ? null : before;
      const study = {
        course_id: input.course_id === undefined ? before.course?.id ?? null : input.course_id,
        lessons_passed: input.lessons_passed === undefined ? kept?.lessons_passed ?? null : input.lessons_passed,
        minutes_studied: input.minutes_studied === undefined ? kept?.minutes_studied ?? null : input.minutes_studied,
      };
      if (input.course_id !== undefined || input.lessons_passed !== undefined || input.minutes_studied !== undefined) await reserveLessons(study, id, tx);

      // Slug yang pernah terbit tidak ikut berubah saat judul diganti, supaya tautan lama tetap hidup.
      const renamed = input.title !== undefined && input.title !== before.title && !before.published_at;
      const slug = input.slug !== undefined || renamed
        ? await this.pickSlug(input.slug, input.title ?? before.title, id, tx)
        : undefined;
      await tx.update(entries).set({
        title: input.title,
        slug,
        excerpt: input.excerpt,
        bodyMd: input.body_md,
        categoryId: input.category === undefined ? undefined : await this.categoryId(input.category, tx),
        status: input.status,
        entryDate: input.entry_date,
        entryTime: input.entry_time,
        calories: input.calories,
        bookId: input.book_id,
        pagesRead: input.pages_read,
        // Lamanya milik bukunya, jadi ikut kosong saat bukunya dilepas.
        minutesRead: input.book_id === null ? null : input.minutes_read,
        courseId: study.course_id,
        lessonsPassed: study.lessons_passed,
        minutesStudied: study.minutes_studied,
        coverId: input.cover_id,
        publishedAt: input.status === 'publik' && !before.published_at ? new Date() : undefined,
        updatedBy: ctx.actorId,
      }).where(eq(entries.id, id));
      if (input.tags) await this.repo.setTags(id, input.tags, tx);

      const after = this.found(await this.repo.findById(id, tx));
      await this.audit.record(ctx, 'updated', { type: 'entry', id }, changesOf(audited(before), audited(after)), tx);
      return after;
    });
  }

  remove(id: string, ctx: AuditContext) {
    return this.db.transaction(async (tx) => {
      const rows = await tx.update(entries).set({ deletedAt: new Date(), deletedBy: ctx.actorId })
        .where(and(eq(entries.id, id), isNull(entries.deletedAt))).returning({ title: entries.title });
      if (rows.length === 0) throw new NotFoundException();
      await this.audit.record(ctx, 'deleted', { type: 'entry', id }, { old: rows[0]! }, tx);
    });
  }

  /** FOR SHARE menahan kategori ini agar tidak terhapus sebelum catatannya selesai disimpan. */
  private async categoryId(slug: string, tx: Executor) {
    const [row] = await tx.select({ id: categories.id }).from(categories)
      .where(and(eq(categories.slug, slug), isNull(categories.deletedAt))).for('share');
    if (!row) throw new DetailedException(422, { category: ['Pilih kategorinya dulu.'] });
    return row.id;
  }

  private async paginate(filter: ListFilter) {
    const { rows, total } = await this.repo.list(filter);
    return {
      data: rows,
      meta: { current_page: filter.page, per_page: filter.per_page, total, last_page: Math.max(1, Math.ceil(total / filter.per_page)) },
    };
  }

  private async pickSlug(requested: string | undefined, title: string, id: string | null, tx: Executor) {
    const base = requested ?? slugify(title);
    const taken = await this.repo.takenSlugs(base, id, tx);
    // Slug yang diketik sendiri tidak diam-diam diganti.
    if (requested && taken.has(requested)) throw new DetailedException(422, { slug: ['Slug ini sudah dipakai catatan lain.'] });
    return nextFreeSlug(base, taken);
  }

  private found<T>(row: T | null): T {
    if (!row) throw new NotFoundException();
    return row;
  }
}
