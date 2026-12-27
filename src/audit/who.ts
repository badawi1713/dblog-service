import { type SQLWrapper, sql } from 'drizzle-orm';
import { users } from '../database/schema.js';

/** Akun admin di balik sebuah kolom *_by. Null berarti bukan dari admin, misalnya hasil import atau pengunjung. */
export const whoOf = (column: SQLWrapper) => sql<string | null>`(select ${users.email} from ${users} where ${users.id} = ${column})`;

/** Waktu dan pelaku hanya untuk admin. Semua jawaban publik melewati fungsi ini, supaya email admin tidak ikut terkirim. */
export function forPublic<T extends { created_at: Date; created_by?: string | null; updated_by: string | null }>({ created_at: _at, created_by: _by, updated_by: _to, ...rest }: T) {
  return rest;
}
