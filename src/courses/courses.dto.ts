import { z } from 'zod';

const LESSONS = 'Tulis angka 1 sampai 1.000, atau kosongkan.';

export const createCourseSchema = z.strictObject({
  name: z.string().trim().min(1, 'Nama mata kuliahnya belum diisi.').max(80, 'Namanya maksimal 80 karakter.'),
  // Kosong untuk mata kuliah tanpa jumlah pertemuan tetap. Progresnya cukup total waktunya.
  lessons: z.number(LESSONS).int(LESSONS).min(1, LESSONS).max(1000, LESSONS).nullable().default(null),
});
export type CreateCourse = z.infer<typeof createCourseSchema>;

export const replaceCourseSchema = createCourseSchema.extend({ updated_at: z.iso.datetime() });
export type ReplaceCourse = z.infer<typeof replaceCourseSchema>;
