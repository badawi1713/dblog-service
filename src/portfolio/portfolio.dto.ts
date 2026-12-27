import { z } from 'zod';
import { STATUSES } from '../database/schema.js';

const text = (max: number) => z.string().trim().max(max, `Paling panjang ${max} karakter.`).default('');
const required = (max: number, message: string) => z.string().trim().min(1, message).max(max, `Paling panjang ${max} karakter.`);
const webUrl = z.url({ protocol: /^https?$/, hostname: z.regexes.domain, error: 'Tulis alamat lengkap, misalnya https://contoh.com.' }).max(500);
const names = (max: number) => z.array(z.string().trim().min(1).max(40, 'Tiap nama paling panjang 40 karakter.')).max(max, `Paling banyak ${max}.`).default([]);
const body = z.string().max(200_000, 'Isi terlalu panjang.').default('');
const month = z.string().regex(/^(19|20)\d{2}-(0[1-9]|1[0-2])$/, 'Pilih bulan dan tahun.');

/** Waktu ubah yang dilihat editor. Kalau sudah berbeda, ada perubahan lain dan hasilnya 409. */
const version = { updated_at: z.iso.datetime() };

export const profileSchema = z.strictObject({
  name: required(80, 'Nama wajib diisi.'),
  headline: text(120),
  intro: text(400),
  about_md: body,
  skills: names(30),
  links: z.array(z.strictObject({
    label: required(30, 'Nama tautan wajib diisi.'),
    // Hanya https dan mailto, supaya javascript: tidak pernah menjadi tautan di website.
    url: z.union([webUrl, z.string().regex(/^mailto:[^\s@]+@[^\s@]+\.[^\s@]+$/)], 'Tulis alamat https:// atau mailto:.'),
  })).max(6, 'Paling banyak 6 tautan.').default([]),
  photo_id: z.uuid().nullable().default(null),
  updated_at: z.iso.datetime().nullable().default(null),
});
export type ProfileInput = z.infer<typeof profileSchema>;

const project = {
  title: required(120, 'Nama proyek wajib diisi.'),
  summary: text(300),
  role: text(80),
  year: z.number('Tahun wajib diisi.').int().min(1990, 'Tahun tidak masuk akal.').max(2100, 'Tahun tidak masuk akal.'),
  stack: names(20),
  url: z.union([z.literal(''), webUrl], 'Tulis alamat lengkap, misalnya https://contoh.com.').default(''),
  repo_url: z.union([z.literal(''), webUrl], 'Tulis alamat lengkap, misalnya https://contoh.com.').default(''),
  body_md: body,
  status: z.enum(STATUSES, 'Pilih salah satu status.').default('privat'),
  position: z.number().int().min(0).max(999).default(0),
  cover_id: z.uuid().nullable().default(null),
};
export const createProjectSchema = z.strictObject(project);
export type CreateProject = z.infer<typeof createProjectSchema>;
export const replaceProjectSchema = z.strictObject({ ...project, ...version });
export type ReplaceProject = z.infer<typeof replaceProjectSchema>;

const experience = {
  company: required(120, 'Nama tempat wajib diisi.'),
  role: required(120, 'Posisi wajib diisi.'),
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
