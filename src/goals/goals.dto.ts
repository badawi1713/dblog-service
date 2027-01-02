import { z } from 'zod';
import { MAX_RUPIAH } from '../database/schema.js';

const rupiah = (empty: string, min: number, tooLow: string) => z.number(empty).int('Tulis rupiahnya tanpa koma.').min(min, tooLow).max(MAX_RUPIAH, 'Maksimal Rp1 triliun.');

export const createGoalSchema = z.strictObject({
  name: z.string().trim().min(1, 'Nama barangnya belum diisi.').max(80, 'Namanya maksimal 80 karakter.'),
  note: z.string().trim().max(200, 'Keterangannya maksimal 200 karakter.').default(''),
  price: rupiah('Harganya belum diisi.', 1, 'Harganya minimal Rp1.'),
  opening: rupiah('Tulis saldonya sebagai angka.', 0, 'Saldonya nggak bisa minus.').default(0),
  target_at: z.iso.datetime({ offset: true, error: 'Pilih tanggal dan jam targetnya.' }),
  cover_id: z.uuid().nullable().default(null),
  is_public: z.boolean().default(false),
  bought: z.boolean().default(false),
});
export type CreateGoal = z.infer<typeof createGoalSchema>;

export const replaceGoalSchema = createGoalSchema.extend({ updated_at: z.iso.datetime() });
export type ReplaceGoal = z.infer<typeof replaceGoalSchema>;

export const addSavingsSchema = z.strictObject({ amount: rupiah('Tulis dulu jumlahnya.', 1, 'Minimal Rp1.'), saved_on: z.iso.date('Pilih tanggalnya.') });
export type AddSavings = z.infer<typeof addSavingsSchema>;
