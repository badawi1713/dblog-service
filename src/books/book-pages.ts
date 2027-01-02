import { and, eq, isNull, ne, sql } from 'drizzle-orm';
import type { Executor } from '../audit/audit.service.js';
import { DetailedException } from '../common/error.filter.js';
import { books, entries } from '../database/schema.js';

/** Jumlah halaman buku ini di semua catatan yang belum dihapus, kecuali `exceptEntryId`. */
export async function pagesReadOf(bookId: string, exceptEntryId: string | null, tx: Executor) {
  const [row] = await tx.select({ read: sql<number>`coalesce(sum(${entries.pagesRead}), 0)::int` }).from(entries)
    .where(and(eq(entries.bookId, bookId), isNull(entries.deletedAt), exceptEntryId ? ne(entries.id, exceptEntryId) : undefined));
  return row!.read;
}

/** Memastikan buku dan halamannya diisi bersama, dan total bacaannya tidak melebihi tebal buku. */
export async function reserveBookPages({ book_id, pages_read, minutes_read }: { book_id: string | null; pages_read: number | null; minutes_read: number | null }, entryId: string | null, tx: Executor) {
  if (!book_id && pages_read === null && minutes_read === null) return;
  if (!book_id) throw new DetailedException(422, { book_id: ['Pilih bukunya dulu.'] });
  if (pages_read === null) throw new DetailedException(422, { pages_read: ['Isi dulu berapa halaman yang dibaca.'] });
  // FOR UPDATE membuat dua catatan untuk buku yang sama bergantian, jadi jumlahnya tidak bisa lewat bersama-sama.
  const [book] = await tx.select({ pages: books.pages }).from(books).where(and(eq(books.id, book_id), isNull(books.deletedAt))).for('update');
  if (!book) throw new DetailedException(422, { book_id: ['Bukunya sudah nggak ada. Pilih buku lain.'] });
  const left = book.pages - await pagesReadOf(book_id, entryId, tx);
  if (pages_read > left) throw new DetailedException(422, { pages_read: [left > 0 ? `Sisanya tinggal ${left} halaman.` : 'Buku ini sudah selesai dibaca.'] });
}
