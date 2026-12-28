import { Inject, Injectable, Logger } from '@nestjs/common';
import { eq } from 'drizzle-orm';
import { z } from 'zod';
import { DetailedException } from '../common/error.filter.js';
import { DB, type Database } from '../database/database.module.js';
import { pokemon, type POKEMON_GENDERS } from '../database/schema.js';
import { baseOf, dexOf, LAST_NUMBER, REGIONAL, SHINY } from './regional.js';

export const TYPES = [
  'normal', 'fire', 'water', 'electric', 'grass', 'ice', 'fighting', 'poison', 'ground', 'flying', 'psychic', 'bug', 'rock', 'ghost', 'dragon', 'dark', 'steel', 'fairy',
] as const;
export type PokemonType = (typeof TYPES)[number];
export type PokemonGender = (typeof POKEMON_GENDERS)[number];
export interface Pokemon { number: number; /** Nomor National Dex, untuk ditampilkan. */ dex: number; name: string; types: PokemonType[]; stats: number[]; genders: PokemonGender[]; sprite: string; sprite_female: string | null }

const API = 'https://pokeapi.co/api/v2';
const SPRITES = 'https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon';
const DAY = 86_400_000;
const REST = 30_000;
const MAX_SPRITE = 40_000;
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47]);

const listSchema = z.object({ results: z.array(z.object({ name: z.string().max(60) })).length(LAST_NUMBER) });
const speciesSchema = z.object({ /** Bagian betina dari delapan, atau -1 kalau tanpa gender. */ gender_rate: z.number().int().min(-1).max(8), names: z.array(z.object({ name: z.string().max(60), language: z.object({ name: z.string() }) })) });
const pokemonSchema = z.object({
  types: z.array(z.object({ type: z.object({ name: z.enum(TYPES) }) })).min(1).max(2),
  // Urutannya selalu HP, Attack, Defense, Sp. Atk, Sp. Def, Speed.
  stats: z.array(z.object({ base_stat: z.number().int().min(1).max(255) })).length(6),
  sprites: z.object({ front_female: z.string().nullable() }),
});
const columns = { number: pokemon.number, name: pokemon.name, types: pokemon.types, stats: pokemon.stats, genders: pokemon.genders, sprite: pokemon.sprite, sprite_female: pokemon.spriteFemale };

/** "mr-mime" menjadi "Mr Mime". Hanya untuk daftar pilihan; nama resminya diambil saat Pokémonnya dipilih. */
const readable = (slug: string) => slug.split('-').map((word) => word.charAt(0).toUpperCase() + word.slice(1)).join(' ');

const gendersOf = (rate: number): PokemonGender[] => (rate === -1 ? ['none'] : rate === 0 ? ['male'] : rate === 8 ? ['female'] : ['male', 'female']);

/** Data dari PokeAPI. Tiap Pokémon diambil sekali lalu disimpan di database, jadi website tetap jalan walau PokeAPI mati. */
@Injectable()
export class PokedexService {
  private readonly logger = new Logger(PokedexService.name);
  private names: { list: { number: number; dex: number; name: string }[]; at: number } | null = null;
  /** Permintaan yang sama dan bersamaan cukup sekali ke PokeAPI. */
  private readonly asking = new Map<string, Promise<unknown>>();
  /** Yang baru gagal tidak langsung dicoba lagi, supaya pengunjung tidak menunggu dan PokeAPI tidak dibanjiri. */
  private readonly resting = new Map<string, number>();

  constructor(@Inject(DB) private readonly db: Database) {}

  async list() {
    if (!this.names || Date.now() - this.names.at > DAY) {
      const { results } = await this.ask('list', 'number', async () => listSchema.parse(await (await this.get(`${API}/pokemon-species?limit=${LAST_NUMBER}`)).json()));
      this.names = { at: Date.now(), list: [
        ...results.map(({ name }, i) => ({ number: i + 1, dex: i + 1, name: readable(name) })),
        ...Array.from(REGIONAL, ([number, { dex, name }]) => ({ number, dex, name })),
      ] };
    }
    return this.names.list;
  }

  /** `field` adalah nama isian yang menampilkan pesannya kalau PokeAPI mati. */
  async find(number: number, field = 'number'): Promise<Pokemon> {
    const [known] = await this.db.select(columns).from(pokemon).where(eq(pokemon.number, number));
    const dex = dexOf(number);
    if (known) return { ...known, dex } as Pokemon;
    const base = baseOf(number);
    const look = number > SHINY ? 'shiny/' : '';
    return this.ask(String(number), field, async () => {
      const [data, species, sprite] = await Promise.all([this.get(`${API}/pokemon/${base}`), this.get(`${API}/pokemon-species/${dex}`), this.sprite(`${look}${base}`)]);
      const { types, stats, sprites } = pokemonSchema.parse(await data.json());
      const { names, gender_rate } = speciesSchema.parse(await species.json());
      const name = REGIONAL.get(base)?.name ?? names.find(({ language }) => language.name === 'en')?.name;
      if (!name) throw new Error('Isi tidak sesuai');
      const found: Pokemon = {
        number, dex, name: look ? `Shiny ${name}` : name, types: types.map(({ type }) => type.name), stats: stats.map((stat) => stat.base_stat), genders: gendersOf(gender_rate), sprite,
        sprite_female: sprites.front_female ? await this.femaleSprite(`${look}female/${base}`) : null,
      };
      const { sprite_female: spriteFemale, dex: _dex, ...rest } = found;
      await this.db.insert(pokemon).values({ ...rest, spriteFemale }).onConflictDoNothing();
      return found;
    });
  }

  private async sprite(path: string) {
    const bytes = Buffer.from(await (await this.get(`${SPRITES}/${path}.png`)).arrayBuffer());
    if (bytes.length > MAX_SPRITE || !bytes.subarray(0, 4).equals(PNG)) throw new Error('Isi tidak sesuai');
    return `data:image/png;base64,${bytes.toString('base64')}`;
  }

  /** PokeAPI kadang menyebut sprite betina yang berkasnya tidak ada, misalnya Hisuian Lilligant. Yang dipakai lalu sprite biasanya. */
  private async femaleSprite(path: string) {
    try {
      return await this.sprite(path);
    } catch (error) {
      if (error instanceof Error && error.message === 'HTTP 404') return null;
      throw error;
    }
  }

  private async get(url: string) {
    const res = await fetch(url, { signal: AbortSignal.timeout(6000), redirect: 'error' });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return res;
  }

  private async ask<T>(key: string, field: string, work: () => Promise<T>): Promise<T> {
    try {
      if ((this.resting.get(key) ?? 0) > Date.now()) throw new Error('baru saja gagal');
      const running = (this.asking.get(key) as Promise<T> | undefined) ?? work();
      this.asking.set(key, running);
      const result = await running;
      this.resting.delete(key);
      return result;
    } catch (error) {
      if ((this.resting.get(key) ?? 0) <= Date.now()) {
        this.resting.set(key, Date.now() + REST);
        this.logger.warn(`PokeAPI tidak bisa dipakai: ${error instanceof Error ? `${error.name} ${error.message}`.slice(0, 200) : 'galat'}`);
      }
      throw new DetailedException(503, { [field]: ['PokeAPI lagi nggak bisa dihubungi. Tunggu sebentar, lalu coba lagi.'] });
    } finally {
      this.asking.delete(key);
    }
  }
}
