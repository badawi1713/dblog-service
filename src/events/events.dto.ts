import { z } from 'zod';
import { EVENT_KINDS } from '../database/schema.js';

const day = z.iso.date('Pilih tanggalnya dulu.').refine((value) => value >= '2000-01-01' && value <= '2100-12-31', 'Pilih tahun antara 2000 dan 2100.');
const dayNumber = (value: string) => Date.parse(value) / 86_400_000;

const fields = z.strictObject({
  title: z.string().trim().min(1, 'Nama acaranya belum diisi.').max(120, 'Nama acaranya maksimal 120 karakter.'),
  kind: z.enum(EVENT_KINDS, 'Pilih jenisnya dulu.'),
  starts_on: day,
  ends_on: day,
  start_time: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Tulis jamnya seperti 19:30.').nullable().default(null),
  note: z.string().trim().max(300, 'Keterangannya maksimal 300 karakter.').default(''),
});
const ordered = (value: { starts_on: string; ends_on: string }) => value.ends_on >= value.starts_on;
const wrongOrder = { path: ['ends_on'], message: 'Tanggal selesainya mendahului tanggal mulai.' };

export const createEventSchema = fields.refine(ordered, wrongOrder);
export type CreateEvent = z.infer<typeof createEventSchema>;
export const replaceEventSchema = fields.extend({ updated_at: z.iso.datetime() }).refine(ordered, wrongOrder);
export type ReplaceEvent = z.infer<typeof replaceEventSchema>;

export const rangeSchema = z.object({ from: day, to: day })
  .refine(({ from, to }) => to >= from && dayNumber(to) - dayNumber(from) <= 366, { path: ['to'], message: 'Rentangnya maksimal satu tahun.' });
export type Range = z.infer<typeof rangeSchema>;
