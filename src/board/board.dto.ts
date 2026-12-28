import { z } from 'zod';
import { pokemonNumber } from '../team/team.dto.js';
import { NOTE_COLORS, NOTE_STATUSES, type TextStyle } from '../database/schema.js';

const LINK = /https?:|www\.|\b[a-z0-9-]+\.(?:com|net|org|id|co|me|io|xyz|info|biz|link|site|top|shop|online|app|dev|ly|gg|my|club|live|store|ru|cn)\b/i;

/** Dihitung seperti yang terlihat, jadi satu emoji keluarga tetap satu karakter. */
const letters = new Intl.Segmenter('id', { granularity: 'grapheme' });
const visibleLength = (text: string) => [...letters.segment(text)].length;

/** Membuang karakter yang bisa menyamarkan atau merusak tampilan: kontrol, pembalik arah tulisan, dan tumpukan tanda aksen. */
export const cleanText = (text: string) => text.normalize('NFC')
  .replace(/\r\n?/g, '\n')
  // oxlint-disable-next-line no-control-regex -- karakter inilah yang memang dibuang
  .replace(/[\u0000-\u0009\u000b-\u001f\u007f-\u009f\u00ad\u200b\u200e\u200f\u2028-\u202e\u2060-\u2069\ufeff]/g, '')
  .replace(/(\p{M}{4})\p{M}+/gu, '$1')
  .replace(/\n{3,}/g, '\n\n')
  .trim();

const noLink = (value: string) => !LINK.test(value);

/** Formulir bergambar mengirim semuanya sebagai teks, jadi JSON-nya dibuka dulu. */
function fromJson(value: unknown): unknown {
  if (typeof value !== 'string') return value;
  try {
    return JSON.parse(value);
  } catch {
    return value;
  }
}
const BAD_STYLES = 'Format tulisannya nggak bisa dibaca.';
const position = z.number().int().min(0).max(600);
const styles = z.preprocess(fromJson, z.array(z.tuple([position, position, z.enum(['b', 'i', 's'])]), BAD_STYLES).max(300, BAD_STYLES)).default([]);
const stylesFit = ({ body, styles }: { body: string; styles: TextStyle[] }) => styles.every(([start, end]) => start < end && end <= body.length);
const misfit = { error: BAD_STYLES, path: ['body'] };

const noteFields = z.strictObject({
  name: z.string().max(200).transform((value) => cleanText(value).replaceAll('\n', ' '))
    .pipe(z.string().max(30, 'Namanya maksimal 30 karakter.').refine(noLink, 'Namanya jangan pakai link, ya.')).default(''),
  body: z.string('Catatannya belum diisi.').max(2000, 'Catatannya maksimal 255 karakter.').transform(cleanText)
    .pipe(z.string().min(1, 'Catatannya belum diisi.').refine((value) => Array.from(value).length <= 255, 'Catatannya maksimal 255 karakter.').refine(noLink, 'Link nggak bisa dipasang di papan ini.')),
  styles,
  pokemon: z.preprocess(fromJson, pokemonNumber.nullable()).default(null),
  color: z.enum(NOTE_COLORS, 'Pilih warnanya dulu.'),
  /** Jebakan bot: isian ini tersembunyi, jadi orang tidak pernah mengisinya. */
  website: z.string().max(0, 'Catatannya nggak bisa dikirim.').default(''),
});
export const noteSchema = noteFields.refine(stylesFit, misfit);
export type NoteInput = z.infer<typeof noteSchema>;

/** Saat mengedit, gambar lama bisa dilepas. Gambar baru yang ikut dikirim selalu menggantikannya. */
export const editNoteSchema = noteFields.extend({ image: z.enum(['tetap', 'lepas']).default('tetap') }).refine(stylesFit, misfit);
export type EditNote = z.infer<typeof editNoteSchema>;

export const reviewSchema = z.strictObject({
  status: z.enum(NOTE_STATUSES, 'Pilih statusnya dulu.'),
  reply: z.string().max(300, 'Balasannya maksimal 15 karakter.').transform((value) => cleanText(value).replaceAll('\n', ' '))
    .refine((value) => visibleLength(value) <= 15, 'Balasannya maksimal 15 karakter.').default(''),
  reply_pokemon: pokemonNumber.nullable().default(null),
  /** Versi yang dibaca admin, supaya isi yang baru diganti penulisnya tidak ikut disetujui. */
  updated_at: z.iso.datetime(),
});
export type Review = z.infer<typeof reviewSchema>;

const page = z.coerce.number().int().min(1).max(10_000).default(1);
export const boardQuerySchema = z.object({ page });
export type BoardQuery = z.infer<typeof boardQuerySchema>;
export const adminBoardQuerySchema = z.object({ page, status: z.enum([...NOTE_STATUSES, 'dihapus']).default('menunggu') });
export type AdminBoardQuery = z.infer<typeof adminBoardQuerySchema>;
