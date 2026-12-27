import { z } from 'zod';
import { STATUSES } from '../database/schema.js';
import { toSlug } from './slug.js';

const page = {
  page: z.coerce.number().int().min(1).max(10_000).default(1),
  per_page: z.coerce.number().int().min(1).max(100).default(20),
};
const filters = {
  category: z.string().max(80).optional(),
  search: z.string().trim().max(100).optional().transform((v) => v || undefined),
};

export const publicListSchema = z.object({
  ...page,
  ...filters,
  tag: z.string().max(80).optional(),
  month: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'Tulis bulan sebagai YYYY-MM.').optional(),
  gallery: z.enum(['true']).optional(),
});
export type PublicListQuery = z.infer<typeof publicListSchema>;

export const adminListSchema = z.object({ ...page, ...filters, status: z.enum(STATUSES).optional() });
export type AdminListQuery = z.infer<typeof adminListSchema>;

const fields = {
  title: z.string().trim().min(1, 'Judul wajib diisi.').max(200, 'Judul paling panjang 200 karakter.'),
  excerpt: z.string().trim().max(300, 'Cuplikan paling panjang 300 karakter.'),
  body_md: z.string().max(200_000, 'Isi catatan terlalu panjang.'),
  // Slug kategori. Keberadaannya diperiksa di EntriesService, karena daftarnya ada di database.
  category: z.string('Pilih salah satu kategori.').min(1, 'Pilih salah satu kategori.').max(80),
  status: z.enum(STATUSES, 'Pilih salah satu status.'),
  entry_date: z.iso.date('Tulis tanggal sebagai YYYY-MM-DD.'),
  tags: z.array(z.string().trim().min(1).max(40).refine((name) => toSlug(name) !== '', 'Tag perlu huruf Latin atau angka.')).max(10, 'Paling banyak 10 tag.'),
  cover_id: z.uuid().nullable(),
};
const slug = z.string().max(80).regex(/^[a-z0-9]+(-[a-z0-9]+)*$/, 'Slug hanya huruf kecil, angka, dan tanda hubung.');

export const createEntrySchema = z.strictObject({
  ...fields,
  excerpt: fields.excerpt.default(''),
  body_md: fields.body_md.default(''),
  status: fields.status.default('privat'),
  tags: fields.tags.default([]),
  cover_id: fields.cover_id.default(null),
  slug: slug.optional(),
});
export type CreateEntry = z.infer<typeof createEntrySchema>;

export const updateEntrySchema = z.strictObject({
  ...z.object(fields).partial().shape,
  slug: slug.optional(),
  // Waktu ubah yang dilihat editor. Kalau sudah berbeda, ada perubahan lain dan hasilnya 409.
  updated_at: z.iso.datetime(),
});
export type UpdateEntry = z.infer<typeof updateEntrySchema>;
