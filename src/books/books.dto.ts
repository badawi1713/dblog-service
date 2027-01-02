import { z } from 'zod';

const YEAR = 'Tulis tahunnya empat angka, misalnya 2005.';
const PAGES = 'Tulis angka 1 sampai 10.000.';

export const createBookSchema = z.strictObject({
  title: z.string().trim().min(1, 'Judul bukunya belum diisi.').max(150, 'Judul bukunya maksimal 150 karakter.'),
  author: z.string().trim().max(120, 'Nama penulisnya maksimal 120 karakter.').default(''),
  pages: z.number(PAGES).int(PAGES).min(1, PAGES).max(10_000, PAGES),
  year: z.number(YEAR).int(YEAR).min(1000, YEAR).max(2100, YEAR).nullable().default(null),
  synopsis: z.string().trim().max(2000, 'Sinopsisnya maksimal 2.000 karakter.').default(''),
  cover_id: z.uuid().nullable().default(null),
});
export type CreateBook = z.infer<typeof createBookSchema>;

export const replaceBookSchema = createBookSchema.extend({ updated_at: z.iso.datetime() });
export type ReplaceBook = z.infer<typeof replaceBookSchema>;
