import { sql } from 'drizzle-orm';

export interface BookCover { id: string; width: number; height: number; alt: string }

/** Sampul sebagai satu objek JSON. Lewat subquery, karena di catatan tabel media sudah dipakai untuk cover catatannya sendiri. */
export const bookCover = sql<BookCover | null>`(
  select json_build_object('id', m.id, 'width', m.width, 'height', m.height, 'alt', m.alt)
  from media m where m.id = ${sql.raw('"books"."cover_id"')} and m.deleted_at is null
)`;
