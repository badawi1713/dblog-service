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

export const onThisDaySchema = z.object({ date: z.iso.date('Tulis tanggal sebagai YYYY-MM-DD.') });

export const adminListSchema = z.object({ ...page, ...filters, status: z.enum(STATUSES).optional() });
export type AdminListQuery = z.infer<typeof adminListSchema>;

const fields = {
  title: z.string().trim().min(1, 'Judulnya belum diisi.').max(200, 'Judulnya maksimal 200 karakter.'),
  excerpt: z.string().trim().max(300, 'Cuplikannya maksimal 300 karakter.'),
  body_md: z.string().max(200_000, 'Isi catatannya kepanjangan.'),
  // Slug kategori. Keberadaannya diperiksa di EntriesService, karena daftarnya ada di database.
  category: z.string('Pilih kategorinya dulu.').min(1, 'Pilih kategorinya dulu.').max(80),
  status: z.enum(STATUSES, 'Pilih statusnya dulu.'),
  entry_date: z.iso.date('Tulis tanggal sebagai YYYY-MM-DD.'),
  entry_time: z.iso.time({ precision: -1, error: 'Tulis jam sebagai JJ:MM.' }).nullable(),
  calories: z.number('Tulis kalori sebagai angka.').int('Tulis kalori tanpa koma.').min(1, 'Kalorinya minimal 1.').max(10_000, 'Kalorinya maksimal 10.000.').nullable(),
  tags: z.array(z.string().trim().min(1, 'Ada tag yang kosong.').max(40, 'Tiap tag maksimal 40 karakter.').refine((name) => toSlug(name) !== '', 'Tag harus ada huruf Latin atau angkanya.')).max(10, 'Maksimal 10 tag.'),
  cover_id: z.uuid().nullable(),
  // Keduanya diisi bersama. Diperiksa di EntriesService, karena PATCH boleh mengirim salah satunya saja.
  book_id: z.uuid('Pilih bukunya dulu.').nullable(),
  pages_read: z.number('Tulis jumlah halamannya sebagai angka.').int('Tulis jumlah halamannya tanpa koma.').min(1, 'Minimal 1 halaman.').max(10_000, 'Maksimal 10.000 halaman.').nullable(),
  minutes_read: z.number('Tulis lamanya sebagai angka.').int('Tulis menitnya tanpa koma.').min(1, 'Minimal 1 menit.').max(1440, 'Maksimal 1.440 menit, yaitu sehari.').nullable(),
  // Lama dan pertemuannya boleh kosong, tetapi tidak boleh diisi tanpa mata kuliah. Diperiksa di EntriesService.
  course_id: z.uuid('Pilih mata kuliahnya dulu.').nullable(),
  lessons_passed: z.number('Tulis jumlah pertemuannya sebagai angka.').int('Tulis jumlah pertemuannya tanpa koma.').min(1, 'Minimal 1 pertemuan, atau kosongkan.').max(1000, 'Maksimal 1.000 pertemuan.').nullable(),
  minutes_studied: z.number('Tulis lamanya sebagai angka.').int('Tulis menitnya tanpa koma.').min(1, 'Minimal 1 menit.').max(1440, 'Maksimal 1.440 menit, yaitu sehari.').nullable(),
};
const slug = z.string().max(80, 'Slug maksimal 80 karakter.').regex(/^[a-z0-9]+(-[a-z0-9]+)*$/, 'Slug cuma boleh huruf kecil, angka, dan tanda hubung.');

export const createEntrySchema = z.strictObject({
  ...fields,
  excerpt: fields.excerpt.default(''),
  body_md: fields.body_md.default(''),
  status: fields.status.default('privat'),
  tags: fields.tags.default([]),
  entry_time: fields.entry_time.default(null),
  calories: fields.calories.default(null),
  cover_id: fields.cover_id.default(null),
  book_id: fields.book_id.default(null),
  pages_read: fields.pages_read.default(null),
  minutes_read: fields.minutes_read.default(null),
  course_id: fields.course_id.default(null),
  lessons_passed: fields.lessons_passed.default(null),
  minutes_studied: fields.minutes_studied.default(null),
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
