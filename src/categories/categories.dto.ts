import { z } from 'zod';
import { toSlug } from '../entries/slug.js';

/** Website hanya punya gambar untuk ikon dan warna ini. Kalau menambah, tambah juga di frontend/src/lib/category-look.ts. */
export const ICONS = [
  'barbell', 'run', 'bike', 'mountain', 'paw', 'pokeball', 'fish', 'leaf', 'flower', 'tree', 'brush', 'camera', 'film',
  'music', 'book', 'graduation', 'code', 'briefcase', 'game', 'puzzle', 'food', 'coffee', 'plane', 'house', 'heart',
] as const;
export const COLORS = ['coral', 'yellow', 'lilac', 'teal', 'green', 'sky', 'pink', 'sand', 'peach', 'lemon', 'mint', 'periwinkle', 'orchid', 'stone'] as const;

export const createCategorySchema = z.strictObject({
  name: z.string().trim().min(1, 'Namanya belum diisi.').max(24, 'Namanya maksimal 24 karakter.')
    .refine((name) => name === '' || toSlug(name) !== '', 'Namanya harus ada huruf Latin atau angkanya.'),
  icon: z.enum(ICONS, 'Pilih ikonnya dulu.'),
  color: z.enum(COLORS, 'Pilih warnanya dulu.'),
  position: z.number('Tulis angka 0 sampai 999.').int('Tulis angka 0 sampai 999.').min(0, 'Tulis angka 0 sampai 999.').max(999, 'Tulis angka 0 sampai 999.').default(0),
  show_in_gallery: z.boolean().default(false),
});
export type CreateCategory = z.infer<typeof createCategorySchema>;

export const replaceCategorySchema = createCategorySchema.extend({ updated_at: z.iso.datetime() });
export type ReplaceCategory = z.infer<typeof replaceCategorySchema>;
