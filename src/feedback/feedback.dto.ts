import { z } from 'zod';
import { cleanText } from '../board/board.dto.js';

const TOO_LONG = 'Pesannya maksimal 1.000 karakter.';

export const feedbackSchema = z.strictObject({
  body: z.string('Pesannya belum diisi.').max(5000, TOO_LONG).transform(cleanText).pipe(z.string().min(1, 'Pesannya belum diisi.').max(1000, TOO_LONG)),
  /** Jebakan bot: isian ini tersembunyi, jadi orang tidak pernah mengisinya. */
  website: z.string().max(0, 'Pesannya nggak bisa dikirim.').default(''),
});
export type FeedbackInput = z.infer<typeof feedbackSchema>;

export const feedbackQuerySchema = z.object({ status: z.enum(['baru', 'dibaca']).default('baru'), page: z.coerce.number().int().min(1).max(10_000).default(1) });
export type FeedbackQuery = z.infer<typeof feedbackQuerySchema>;

export const readSchema = z.strictObject({ read: z.boolean() });
export type ReadInput = z.infer<typeof readSchema>;
