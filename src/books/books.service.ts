import { ConflictException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { and, count, eq, isNull, max, ne, sql } from 'drizzle-orm';
import { type AuditContext, AuditService, changesOf, type Executor } from '../audit/audit.service.js';
import { whoOf } from '../audit/who.js';
import { DetailedException } from '../common/error.filter.js';
import { DB, type Database } from '../database/database.module.js';
import { books, entries } from '../database/schema.js';
import { assertImage } from '../media/assert-image.js';
import { coverJson } from '../media/cover-json.js';
import type { CreateBook, ReplaceBook } from './books.dto.js';

const notDeleted = isNull(books.deletedAt);
const columns = {
  id: books.id,
  title: books.title,
  author: books.author,
  pages: books.pages,
  year: books.year,
  synopsis: books.synopsis,
  cover: coverJson('"books"."cover_id"'),
  /** Total halaman dari semua catatan buku ini. */
  read: sql<number>`coalesce(sum(${entries.pagesRead}), 0)::int`,
  /** Total menit membaca. Catatan tanpa lama membaca tidak ikut. */
  minutes: sql<number>`coalesce(sum(${entries.minutesRead}), 0)::int`,
  entry_count: count(entries.id),
  last_read_on: max(entries.entryDate),
  created_at: books.createdAt,
  created_by: whoOf(books.createdBy),
  updated_by: whoOf(books.updatedBy),
  updated_at: books.updatedAt,
};
type Book = Awaited<ReturnType<BooksService['get']>>;
const audited = ({ title, author, pages, year, synopsis, cover }: Book) => ({ title, author, pages, year, synopsis, cover_id: cover?.id ?? null });
const values = ({ title, author, pages, year, synopsis, cover_id }: CreateBook) => ({ title, author, pages, year, synopsis, coverId: cover_id });

@Injectable()
export class BooksService {
  constructor(@Inject(DB) private readonly db: Database, @Inject(AuditService) private readonly audit: AuditService) {}

  /** Yang terakhir dibaca di atas. Buku yang belum pernah dibaca memakai tanggal dibuatnya. */
  list() {
    return this.withProgress(this.db)
      .orderBy(sql`coalesce(max(${entries.entryDate}), (${books.createdAt} at time zone 'Asia/Jakarta')::date) desc`, sql`${books.createdAt} desc`).limit(500);
  }

  async get(id: string, tx: Executor = this.db) {
    const [row] = await this.withProgress(tx, id);
    if (!row) throw new NotFoundException();
    return row;
  }

  create(input: CreateBook, ctx: AuditContext) {
    return this.db.transaction(async (tx) => {
      await this.assertFreeTitle(input.title, null, tx);
      await assertImage(input.cover_id, 'cover_id', tx);
      const [row] = await tx.insert(books).values({ ...values(input), createdBy: ctx.actorId, updatedBy: ctx.actorId }).returning({ id: books.id });
      await this.audit.record(ctx, 'created', { type: 'book', id: row!.id }, { new: { title: input.title } }, tx);
      return this.get(row!.id, tx);
    });
  }

  replace(id: string, input: ReplaceBook, ctx: AuditContext) {
    return this.db.transaction(async (tx) => {
      await this.assertFreeTitle(input.title, id, tx);
      await assertImage(input.cover_id, 'cover_id', tx);
      const before = await this.lock(id, tx);
      if (before.updated_at.getTime() !== new Date(input.updated_at).getTime()) throw new ConflictException();
      if (input.pages < before.read) throw new DetailedException(422, { pages: [`Yang sudah dibaca ${before.read} halaman, jadi minimal segitu.`] });
      await tx.update(books).set({ ...values(input), updatedBy: ctx.actorId }).where(eq(books.id, id));
      const after = await this.get(id, tx);
      await this.audit.record(ctx, 'updated', { type: 'book', id }, changesOf(audited(before), audited(after)), tx);
      return after;
    });
  }

  remove(id: string, ctx: AuditContext) {
    return this.db.transaction(async (tx) => {
      const row = await this.lock(id, tx);
      if (row.entry_count > 0) throw new DetailedException(422, { delete: [`Masih dipakai ${row.entry_count} catatan. Ganti buku di catatan itu dulu.`] });
      await tx.update(books).set({ deletedAt: new Date(), deletedBy: ctx.actorId }).where(eq(books.id, id));
      await this.audit.record(ctx, 'deleted', { type: 'book', id }, { old: { title: row.title } }, tx);
    });
  }

  /** Kunci yang sama dipakai saat catatan menyimpan halamannya, jadi jumlahnya tidak berubah di tengah pemeriksaan. */
  private async lock(id: string, tx: Executor) {
    await tx.select({ id: books.id }).from(books).where(eq(books.id, id)).for('update');
    return this.get(id, tx);
  }

  /** LEFT JOIN menjaga buku yang belum punya catatan tetap muncul, dengan progres 0. */
  private withProgress(tx: Executor, id?: string) {
    return tx.select(columns).from(books)
      .leftJoin(entries, and(eq(entries.bookId, books.id), isNull(entries.deletedAt)))
      .where(and(notDeleted, id ? eq(books.id, id) : undefined))
      .groupBy(books.id).$dynamic();
  }

  private async assertFreeTitle(title: string, exceptId: string | null, tx: Executor) {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext('books.title'))`);
    const [taken] = await tx.select({ id: books.id }).from(books)
      .where(and(notDeleted, sql`lower(${books.title}) = lower(${title})`, exceptId ? ne(books.id, exceptId) : undefined));
    if (taken) throw new DetailedException(422, { title: ['Buku dengan judul ini sudah ada.'] });
  }
}
