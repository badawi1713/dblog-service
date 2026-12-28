import { z } from 'zod';
import { POKEMON_GENDERS, TEAM_SIZE } from '../database/schema.js';
import { isPokemon } from './regional.js';

const text = (max: number) => z.string().trim().max(max, `Maksimal ${max} karakter.`).default('');
const between = (max: number, message: string) => z.number({ error: message }).int(message).min(1, message).max(max, message);

const unknown = 'Pilih Pokémon dari daftarnya.';
export const pokemonNumber = z.number({ error: unknown }).refine(isPokemon, unknown);
const member = {
  number: pokemonNumber,
  nickname: text(24),
  level: between(100, 'Isi 1-100.').nullable().default(null),
  gender: z.enum(POKEMON_GENDERS, 'Pilih gendernya dulu.').nullable().default(null),
  reason: text(160),
};
export const createMemberSchema = z.strictObject(member);
export type CreateMember = z.infer<typeof createMemberSchema>;
export const replaceMemberSchema = z.strictObject({ ...member, position: between(TEAM_SIZE, `Pilih urutan 1 sampai ${TEAM_SIZE}.`), updated_at: z.iso.datetime() });
export type ReplaceMember = z.infer<typeof replaceMemberSchema>;
