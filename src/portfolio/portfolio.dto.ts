import { z } from 'zod';
import { PASSPORT_SHOWS, STATUSES } from '../database/schema.js';

const text = (max: number) => z.string().trim().max(max, `Maksimal ${max} karakter.`).default('');
const required = (max: number, message: string) => z.string().trim().min(1, message).max(max, `Maksimal ${max} karakter.`);
const webUrl = z.url({ protocol: /^https?$/, hostname: z.regexes.domain, error: 'Tulis alamat lengkap, misalnya https://contoh.com.' }).max(500, 'Alamatnya maksimal 500 karakter.');
const names = (max: number) => z.array(z.string().trim().min(1).max(40, 'Tiap nama maksimal 40 karakter.')).max(max, `Maksimal ${max} nama.`).default([]);
const body = z.string().max(200_000, 'Isinya kepanjangan.').default('');
const order = 'Tulis angka 0 sampai 999.';
const month = z.string().regex(/^(19|20)\d{2}-(0[1-9]|1[0-2])$/, 'Pilih bulan dan tahunnya.');

/** Waktu ubah yang dilihat editor. Kalau sudah berbeda, ada perubahan lain dan hasilnya 409. */
const version = { updated_at: z.iso.datetime() };

export const profileSchema = z.strictObject({
  name: required(80, 'Namanya belum diisi.'),
  headline: text(120),
  greeting: text(60),
  favorite: text(40),
  intro: text(400),
  about_md: body,
  skills: names(30),
  links: z.array(z.strictObject({
    label: required(30, 'Nama link-nya belum diisi.'),
    // Hanya https dan mailto, supaya javascript: tidak pernah menjadi tautan di website.
    url: z.union([webUrl, z.string().regex(/^mailto:[^\s@]+@[^\s@]+\.[^\s@]+$/)], 'Tulis alamat https:// atau mailto:.'),
  })).max(6, 'Maksimal 6 link.').default([]),
  photo_id: z.uuid().nullable().default(null),
  birth_date: z.iso.date('Tanggal lahirnya belum benar.').refine((value) => value >= '1900-01-01' && value <= new Date().toISOString().slice(0, 10), 'Tanggal lahirnya belum benar.').nullable().default(null),
  passport_badge: z.string().trim().max(14, 'Maksimal 14 karakter.').default('Warga db-log'),
  passport_shows: z.enum(PASSPORT_SHOWS, 'Pilih yang mau ditampilkan.').default('umur'),
  updated_at: z.iso.datetime().nullable().default(null),
});
export type ProfileInput = z.infer<typeof profileSchema>;

const project = {
  title: required(120, 'Nama proyeknya belum diisi.'),
  summary: text(300),
  role: text(80),
  year: z.number('Tahunnya belum diisi.').int('Tulis tahun antara 1990 dan 2100.').min(1990, 'Tulis tahun antara 1990 dan 2100.').max(2100, 'Tulis tahun antara 1990 dan 2100.'),
  stack: names(20),
  url: z.union([z.literal(''), webUrl], 'Tulis alamat lengkap, misalnya https://contoh.com.').default(''),
  repo_url: z.union([z.literal(''), webUrl], 'Tulis alamat lengkap, misalnya https://contoh.com.').default(''),
  body_md: body,
  status: z.enum(STATUSES, 'Pilih statusnya dulu.').default('privat'),
  position: z.number(order).int(order).min(0, order).max(999, order).default(0),
  cover_id: z.uuid().nullable().default(null),
};
export const createProjectSchema = z.strictObject(project);
export type CreateProject = z.infer<typeof createProjectSchema>;
export const replaceProjectSchema = z.strictObject({ ...project, ...version });
export type ReplaceProject = z.infer<typeof replaceProjectSchema>;

const experience = {
  company: required(120, 'Nama tempatnya belum diisi.'),
  role: required(120, 'Posisinya belum diisi.'),
  started: month,
  ended: month.nullable().default(null),
  summary: text(600),
};
const inOrder = (value: { started: string; ended: string | null }) => !value.ended || value.ended >= value.started;
const wrongOrder = { path: ['ended'], error: 'Bulan selesai harus setelah bulan mulai.' };
export const createExperienceSchema = z.strictObject(experience).refine(inOrder, wrongOrder);
export type CreateExperience = z.infer<typeof createExperienceSchema>;
export const replaceExperienceSchema = z.strictObject({ ...experience, ...version }).refine(inOrder, wrongOrder);
export type ReplaceExperience = z.infer<typeof replaceExperienceSchema>;
