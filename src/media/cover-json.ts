import { sql } from 'drizzle-orm';

export interface CoverJson { id: string; width: number; height: number; alt: string }

/** Gambar sebagai satu objek JSON. Lewat subquery, supaya tidak bentrok dengan tabel media yang sudah dipakai query luarnya. */
export const coverJson = (column: '"books"."cover_id"' | '"goals"."cover_id"') => sql<CoverJson | null>`(
  select json_build_object('id', m.id, 'width', m.width, 'height', m.height, 'alt', m.alt)
  from media m where m.id = ${sql.raw(column)} and m.deleted_at is null
)`;
