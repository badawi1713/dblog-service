import { ConflictException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { and, asc, eq, isNull, sql } from 'drizzle-orm';
import { type AuditContext, AuditService, changesOf, type Executor } from '../audit/audit.service.js';
import { forPublic, whoOf } from '../audit/who.js';
import { DetailedException } from '../common/error.filter.js';
import { DB, type Database } from '../database/database.module.js';
import { TEAM_SIZE, teamMembers } from '../database/schema.js';
import { type Pokemon, type PokemonGender, PokedexService } from './pokedex.service.js';
import { dexOf } from './regional.js';
import type { CreateMember, ReplaceMember } from './team.dto.js';

const notDeleted = isNull(teamMembers.deletedAt);
const columns = {
  id: teamMembers.id,
  position: teamMembers.position,
  number: teamMembers.number,
  name: teamMembers.name,
  types: teamMembers.types,
  stats: teamMembers.stats,
  sprite: teamMembers.sprite,
  nickname: teamMembers.nickname,
  level: teamMembers.level,
  gender: teamMembers.gender,
  reason: teamMembers.reason,
  created_at: teamMembers.createdAt,
  created_by: whoOf(teamMembers.createdBy),
  updated_by: whoOf(teamMembers.updatedBy),
  updated_at: teamMembers.updatedAt,
};
const audited = ({ name, nickname, level, gender, reason, position }: { name: string; nickname: string; level: number | null; gender: PokemonGender | null; reason: string; position: number }) => ({ name, nickname, level, gender, reason, position });

/** Data yang disalin ke anggota tim. Spesies yang gendernya cuma satu tidak perlu memilih. */
function copyOf({ number, name, types, stats, genders, sprite, sprite_female }: Pokemon, asked: PokemonGender | null) {
  const gender = genders.length === 1 ? genders[0]! : genders.find((one) => one === asked);
  if (!gender) throw new DetailedException(422, { gender: ['Pilih gendernya dulu.'] });
  return { number, name, types, stats, gender, sprite: (gender === 'female' && sprite_female) || sprite };
}

@Injectable()
export class TeamService {
  constructor(
    @Inject(DB) private readonly db: Database,
    @Inject(AuditService) private readonly audit: AuditService,
    @Inject(PokedexService) private readonly pokedex: PokedexService,
  ) {}

  async listPublic() {
    return (await this.list()).map(forPublic);
  }

  async list(tx: Executor = this.db) {
    const rows = await tx.select(columns).from(teamMembers).where(notDeleted).orderBy(asc(teamMembers.position)).limit(TEAM_SIZE);
    return rows.map((row) => ({ ...row, dex: dexOf(row.number) }));
  }

  async get(id: string, tx: Executor = this.db) {
    const [row] = await tx.select(columns).from(teamMembers).where(and(notDeleted, eq(teamMembers.id, id)));
    if (!row) throw new NotFoundException();
    return { ...row, dex: dexOf(row.number) };
  }

  async create(input: CreateMember, ctx: AuditContext) {
    // Diambil sebelum transaksi, supaya database tidak ikut menunggu PokeAPI.
    const pokemon = copyOf(await this.pokedex.find(input.number), input.gender);
    return this.db.transaction(async (tx) => {
      await this.lock(tx);
      const taken = new Set((await this.list(tx)).map(({ position }) => position));
      const position = Array.from({ length: TEAM_SIZE }, (_, i) => i + 1).find((slot) => !taken.has(slot));
      if (!position) throw new DetailedException(422, { number: [`Timmu sudah penuh ${TEAM_SIZE}. Hapus satu dulu.`] });
      const [row] = await tx.insert(teamMembers).values({ ...input, ...pokemon, position, createdBy: ctx.actorId, updatedBy: ctx.actorId }).returning({ id: teamMembers.id });
      await this.audit.record(ctx, 'created', { type: 'pokemon', id: row!.id }, { new: { name: pokemon.name } }, tx);
      return this.get(row!.id, tx);
    });
  }

  async replace(id: string, { updated_at, ...input }: ReplaceMember, ctx: AuditContext) {
    await this.get(id);
    const pokemon = copyOf(await this.pokedex.find(input.number), input.gender);
    return this.db.transaction(async (tx) => {
      await this.lock(tx);
      const before = await this.get(id, tx);
      if (before.updated_at.getTime() !== new Date(updated_at).getTime()) throw new ConflictException();
      if (input.position !== before.position) {
        // Bertukar tempat. Urutan negatif dipakai sebentar, karena indeks uniknya diperiksa di tiap baris.
        const at = (position: number) => and(notDeleted, eq(teamMembers.position, position));
        await tx.update(teamMembers).set({ position: -before.position }).where(eq(teamMembers.id, id));
        await tx.update(teamMembers).set({ position: before.position }).where(at(input.position));
      }
      await tx.update(teamMembers).set({ ...input, ...pokemon, updatedBy: ctx.actorId }).where(eq(teamMembers.id, id));
      const after = await this.get(id, tx);
      await this.audit.record(ctx, 'updated', { type: 'pokemon', id }, changesOf(audited(before), audited(after)), tx);
      return after;
    });
  }

  remove(id: string, ctx: AuditContext) {
    return this.db.transaction(async (tx) => {
      const rows = await tx.update(teamMembers).set({ deletedAt: new Date(), deletedBy: ctx.actorId }).where(and(eq(teamMembers.id, id), notDeleted)).returning({ name: teamMembers.name });
      if (rows.length === 0) throw new NotFoundException();
      await this.audit.record(ctx, 'deleted', { type: 'pokemon', id }, { old: rows[0]! }, tx);
    });
  }

  /** Dua penyimpanan yang bersamaan bergantian, supaya tidak memperebutkan urutan yang sama. */
  private lock(tx: Executor) {
    return tx.execute(sql`select pg_advisory_xact_lock(hashtext('team_members'))`);
  }
}
