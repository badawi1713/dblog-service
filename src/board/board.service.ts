import { ConflictException, Inject, Injectable, Logger, NotFoundException, type OnApplicationShutdown, type OnModuleInit } from '@nestjs/common';
import { alias } from 'drizzle-orm/pg-core';
import { and, asc, count, desc, eq, isNotNull, isNull, lt, or, sql } from 'drizzle-orm';
import { type AuditContext, AuditService, type Executor } from '../audit/audit.service.js';
import { whoOf } from '../audit/who.js';
import { networkOf } from '../auth/network.js';
import { DetailedException, describeError } from '../common/error.filter.js';
import { DB, type Database } from '../database/database.module.js';
import { auditLogs, boardNotes, media, pokemon, type TextStyle } from '../database/schema.js';
import { MediaService } from '../media/media.service.js';
import { Notifier } from '../notify/notifier.service.js';
import { PokedexService } from '../team/pokedex.service.js';
import type { AdminBoardQuery, EditNote, NoteInput, Review } from './board.dto.js';

const PER_PAGE = 12;
/** Kalau antreannya penuh, kiriman baru ditolak dulu supaya serangan dari banyak alamat tidak membanjiri database dan admin. */
const MAX_WAITING = 200;
const DAY_MS = 86_400_000;
/** Kertas di papan paling lebar 340 piksel, jadi 800 tetap tajam di layar rapat. */
const IMAGE_LIMITS = { width: 800, megapixels: 16, queue: 3, gif: true, photoBytes: 2 * 1024 * 1024 };

const notDeleted = isNull(boardNotes.deletedAt);
/** Pokémon di balasan admin. Tabelnya sama dengan stiker catatannya, jadi perlu nama kedua. */
const answer = alias(pokemon, 'answer');
const columns = {
  id: boardNotes.id, name: boardNotes.name, body: boardNotes.body, styles: boardNotes.styles, color: boardNotes.color, reply: boardNotes.reply,
  image: { id: media.id, width: media.width, height: media.height, alt: media.alt, animated: media.animated },
  pokemon: { number: pokemon.number, name: pokemon.name },
  reply_pokemon: { number: answer.number, name: answer.name },
  by_admin: sql<boolean>`${boardNotes.createdBy} is not null`,
  created_at: boardNotes.createdAt, updated_at: boardNotes.updatedAt, reviewed_at: boardNotes.reviewedAt,
};
const ownColumns = { ...columns, status: boardNotes.status };
const adminColumns = { ...ownColumns, reviewed_by: whoOf(boardNotes.reviewedBy), ip: boardNotes.ip, deleted_at: boardNotes.deletedAt };
interface Content { name: string; body: string; styles: TextStyle[]; color: string; pokemon: number | { number: number } | null }
/** Dari kiriman, stikernya berupa nomor. Dari database, berupa nomor dan namanya. */
const contentOf = ({ name, body, styles, color, pokemon: picked }: Content) => ({ name, body, styles, color, pokemon: typeof picked === 'object' ? picked?.number ?? null : picked });
const sameContent = (a: Content, b: Content) => JSON.stringify(contentOf(a)) === JSON.stringify(contentOf(b));
const liveImage = and(eq(media.id, boardNotes.imageId), isNull(media.deletedAt));
const sticker = eq(pokemon.number, boardNotes.pokemon);
const altOf = (name: string) => `Gambar dari ${name || 'Anonim'}`;

const plainIp = (ip: string | null) => ip?.replace(/^::ffff:(?=\d+\.)/i, '') ?? null;

type Prepared = Awaited<ReturnType<MediaService['prepare']>>;

@Injectable()
export class BoardService implements OnModuleInit, OnApplicationShutdown {
  private readonly logger = new Logger('Papan');
  private timer?: NodeJS.Timeout;

  constructor(@Inject(DB) private readonly db: Database, @Inject(AuditService) private readonly audit: AuditService, @Inject(MediaService) private readonly media: MediaService, @Inject(Notifier) private readonly notifier: Notifier, @Inject(PokedexService) private readonly pokedex: PokedexService) {}

  onModuleInit() {
    const run = () => void this.forgetOldAddresses().catch((error: unknown) => this.logger.error(describeError(error)));
    run();
    this.timer = setInterval(run, DAY_MS);
    this.timer.unref();
  }

  onApplicationShutdown() {
    clearInterval(this.timer);
  }

  async listPublic(page: number) {
    const where = and(notDeleted, eq(boardNotes.status, 'tampil'));
    const [data, [total]] = await Promise.all([
      this.db.select(columns).from(boardNotes).leftJoin(media, liveImage).leftJoin(pokemon, sticker).leftJoin(answer, eq(answer.number, boardNotes.replyPokemon)).where(where).orderBy(desc(boardNotes.createdAt), desc(boardNotes.id)).limit(PER_PAGE).offset((page - 1) * PER_PAGE),
      this.db.select({ n: count() }).from(boardNotes).where(where),
    ]);
    return { data, meta: metaOf(page, total!.n) };
  }

  /** Catatan milik satu browser, termasuk yang belum disetujui. */
  listOwn(owner: string) {
    return this.db.select(ownColumns).from(boardNotes).leftJoin(media, liveImage).leftJoin(pokemon, sticker).leftJoin(answer, eq(answer.number, boardNotes.replyPokemon)).where(and(notDeleted, eq(boardNotes.ownerHash, owner))).orderBy(desc(boardNotes.createdAt)).limit(20);
  }

  async submit(input: NoteInput, file: Buffer | undefined, owner: string, ctx: AuditContext) {
    const ip = plainIp(ctx.ip);
    const network = networkOf(ip);
    // Diperiksa sebelum gambarnya diolah, supaya kiriman yang pasti ditolak tidak memakan CPU. Penjaga sebenarnya tetap indeks unik di bawah.
    const [today] = await this.db.select({ id: boardNotes.id }).from(boardNotes).where(and(eq(boardNotes.network, network), eq(boardNotes.postedOn, sql`(now() at time zone 'Asia/Jakarta')::date`)));
    if (today) throw dailyLimit();
    const [waiting] = await this.db.select({ n: count() }).from(boardNotes).where(and(notDeleted, eq(boardNotes.status, 'menunggu')));
    if (waiting!.n >= MAX_WAITING) throw new DetailedException(429, { body: ['Antrean review lagi penuh. Coba lagi besok, ya.'] });
    await this.keepSticker(input);
    const saved = await this.withImage(file, (image) => this.db.transaction(async (tx) => {
      const [row] = await tx.insert(boardNotes)
        .values({ ...contentOf(input), ownerHash: owner, ip, network })
        .onConflictDoNothing({ target: [boardNotes.network, boardNotes.postedOn] })
        .returning({ id: boardNotes.id });
      if (!row) throw dailyLimit();
      if (image) await this.attach(row.id, image, input.name, ctx, tx);
      await this.audit.record(ctx, 'created', { type: 'board_note', id: row.id }, { new: { ...contentOf(input), image: Boolean(image) } }, tx);
      return this.own(row.id, owner, tx);
    }));
    this.notifier.noteWaiting({ name: saved.name, body: saved.body, image: saved.image !== null, edited: false });
    return saved;
  }

  /** Isi atau gambar yang berubah harus direview ulang, jadi catatannya turun dulu dari papan. */
  async editOwn(id: string, input: EditNote, file: Buffer | undefined, owner: string, ctx: AuditContext) {
    await this.own(id, owner, this.db);
    await this.keepSticker(input);
    let cleanUp: (() => Promise<void>) | undefined;
    let changed = false;
    const saved = await this.withImage(file, (image) => this.db.transaction(async (tx) => {
      const before = await this.own(id, owner, tx, true);
      const next = contentOf(input);
      const imageChanged = Boolean(image) || (input.image === 'lepas' && before.image !== null);
      if (!imageChanged && sameContent(before, next)) return before;
      changed = true;
      await tx.update(boardNotes).set({
        ...next, ...(imageChanged ? { imageId: null } : {}), status: 'menunggu', reply: '', replyPokemon: null, reviewedAt: null, reviewedBy: null, updatedAt: sql`clock_timestamp()`,
      }).where(eq(boardNotes.id, id));
      if (image) await this.attach(id, image, input.name, ctx, tx);
      if (imageChanged && before.image) cleanUp = await this.media.retire(before.image.id, ctx, tx);
      await this.audit.record(ctx, 'updated', { type: 'board_note', id }, {
        old: { ...contentOf(before), image: before.image !== null },
        new: { ...next, image: Boolean(image) || (before.image !== null && !imageChanged), ...(image && before.image ? { image_replaced: true } : {}) },
      }, tx);
      return this.own(id, owner, tx);
    }));
    await cleanUp?.();
    if (changed) this.notifier.noteWaiting({ name: saved.name, body: saved.body, image: saved.image !== null, edited: true });
    return saved;
  }

  async removeOwn(id: string, owner: string, ctx: AuditContext) {
    await this.remove(id, ctx, (tx) => this.own(id, owner, tx, true));
  }

  async listAdmin({ page, status }: AdminBoardQuery) {
    const where = status === 'dihapus' ? isNotNull(boardNotes.deletedAt) : and(notDeleted, eq(boardNotes.status, status));
    // Yang menunggu paling lama direview duluan.
    const order = status === 'menunggu' ? asc(boardNotes.updatedAt) : desc(boardNotes.createdAt);
    const [data, [totals]] = await Promise.all([
      this.db.select(adminColumns).from(boardNotes).leftJoin(media, liveImage).leftJoin(pokemon, sticker).leftJoin(answer, eq(answer.number, boardNotes.replyPokemon)).where(where).orderBy(order, desc(boardNotes.id)).limit(PER_PAGE).offset((page - 1) * PER_PAGE),
      this.db.select({
        menunggu: sql<number>`count(*) filter (where ${notDeleted} and ${boardNotes.status} = 'menunggu')::int`,
        tampil: sql<number>`count(*) filter (where ${notDeleted} and ${boardNotes.status} = 'tampil')::int`,
        ditolak: sql<number>`count(*) filter (where ${notDeleted} and ${boardNotes.status} = 'ditolak')::int`,
        dihapus: sql<number>`count(${boardNotes.deletedAt})::int`,
      }).from(boardNotes),
    ]);
    return { data, meta: metaOf(page, totals![status]), counts: totals! };
  }

  async createAsAdmin(input: NoteInput, file: Buffer | undefined, ctx: AuditContext) {
    await this.keepSticker(input);
    return this.withImage(file, (image) => this.db.transaction(async (tx) => {
      const [row] = await tx.insert(boardNotes)
        .values({ ...contentOf(input), status: 'tampil', reviewedAt: sql`now()`, reviewedBy: ctx.actorId, createdBy: ctx.actorId })
        .returning({ id: boardNotes.id });
      if (image) await this.attach(row!.id, image, input.name, ctx, tx);
      await this.audit.record(ctx, 'created', { type: 'board_note', id: row!.id }, { new: { ...contentOf(input), image: Boolean(image) } }, tx);
      return this.get(row!.id, tx);
    }));
  }

  async review(id: string, input: Review, ctx: AuditContext) {
    if (input.reply_pokemon) await this.pokedex.find(input.reply_pokemon, 'reply_pokemon');
    return this.db.transaction(async (tx) => {
      const before = await this.get(id, tx, true);
      if (before.updated_at.getTime() !== new Date(input.updated_at).getTime()) throw new ConflictException();
      const next = { status: input.status, reply: input.reply };
      const waiting = input.status === 'menunggu';
      await tx.update(boardNotes).set({ ...next, replyPokemon: input.reply_pokemon, reviewedAt: waiting ? null : sql`now()`, reviewedBy: waiting ? null : ctx.actorId }).where(eq(boardNotes.id, id));
      await this.audit.record(ctx, 'reviewed', { type: 'board_note', id }, {
        old: { status: before.status, reply: before.reply, reply_pokemon: before.reply_pokemon?.number ?? null }, new: { ...next, reply_pokemon: input.reply_pokemon },
      }, tx);
      return this.get(id, tx);
    });
  }

  async removeAsAdmin(id: string, ctx: AuditContext) {
    await this.remove(id, ctx, (tx) => this.get(id, tx, true));
  }

  /** Rekap semua perubahan satu catatan beserta alamat IP-nya, terlama dulu. */
  history(id: string) {
    return this.db.select({
      id: auditLogs.id, action: auditLogs.action, by_admin: sql<boolean>`${auditLogs.actorId} is not null`, actor: whoOf(auditLogs.actorId),
      ip: sql<string | null>`regexp_replace(${auditLogs.ip}, '^::ffff:', '')`,
      old_values: auditLogs.oldValues, new_values: auditLogs.newValues, created_at: auditLogs.createdAt,
    }).from(auditLogs).where(and(eq(auditLogs.auditableType, 'board_note'), eq(auditLogs.auditableId, id))).orderBy(asc(auditLogs.id)).limit(200);
  }

  /** Alamat IP orang lain adalah data pribadi, jadi hanya disimpan selama berguna. Percobaan login yang gagal ikut dibersihkan. */
  async forgetOldAddresses() {
    const old = sql`now() - interval '90 days'`;
    await this.db.update(boardNotes).set({ ip: null, network: null }).where(and(lt(boardNotes.createdAt, old), or(isNotNull(boardNotes.ip), isNotNull(boardNotes.network))));
    await this.db.update(auditLogs).set({ ip: null, userAgent: null })
      .where(and(isNull(auditLogs.actorId), isNotNull(auditLogs.ip), lt(auditLogs.createdAt, old)));
  }

  /** Berkas gambarnya ikut dihapus, karena penghapus catatan berharap fotonya benar-benar hilang. */
  private async remove(id: string, ctx: AuditContext, find: (tx: Executor) => Promise<Content & { image: { id: string } | null }>) {
    const cleanUp = await this.db.transaction(async (tx) => {
      const before = await find(tx);
      await tx.update(boardNotes).set({ deletedAt: new Date() }).where(eq(boardNotes.id, id));
      await this.audit.record(ctx, 'deleted', { type: 'board_note', id }, { old: { ...contentOf(before), image: before.image !== null } }, tx);
      return before.image ? this.media.retire(before.image.id, ctx, tx) : undefined;
    });
    await cleanUp?.();
  }

  /** Pokémon yang belum pernah dipakai disimpan dulu, sebelum catatannya menunjuk ke sana. */
  private async keepSticker({ pokemon: number }: { pokemon: number | null }) {
    if (number) await this.pokedex.find(number, 'pokemon');
  }

  /** Mengolah gambarnya di luar transaksi, lalu membuang berkasnya kalau penyimpanannya gagal. */
  private async withImage<T>(file: Buffer | undefined, save: (image: Prepared['values'] | null) => Promise<T>): Promise<T> {
    if (!file?.length) return save(null);
    const { values, discard } = await this.media.prepare(file, IMAGE_LIMITS);
    try {
      return await save(values);
    } catch (error) {
      await discard();
      throw error;
    }
  }

  private async attach(id: string, image: Prepared['values'], name: string, ctx: AuditContext, tx: Executor) {
    const { id: imageId } = await this.media.insert(image, altOf(name), ctx, tx);
    await tx.update(boardNotes).set({ imageId }).where(eq(boardNotes.id, id));
  }

  private async own(id: string, owner: string, tx: Executor, lock = false) {
    const query = tx.select(ownColumns).from(boardNotes).leftJoin(media, liveImage).leftJoin(pokemon, sticker).leftJoin(answer, eq(answer.number, boardNotes.replyPokemon)).where(and(eq(boardNotes.id, id), eq(boardNotes.ownerHash, owner), notDeleted));
    const [row] = await (lock ? query.for('update', { of: boardNotes }) : query);
    if (!row) throw new NotFoundException();
    return row;
  }

  private async get(id: string, tx: Executor, lock = false) {
    const query = tx.select(adminColumns).from(boardNotes).leftJoin(media, liveImage).leftJoin(pokemon, sticker).leftJoin(answer, eq(answer.number, boardNotes.replyPokemon)).where(and(eq(boardNotes.id, id), notDeleted));
    const [row] = await (lock ? query.for('update', { of: boardNotes }) : query);
    if (!row) throw new NotFoundException();
    return row;
  }
}

const dailyLimit = () => new DetailedException(429, { body: ['Dari jaringan internetmu sudah ada satu catatan hari ini. Coba lagi besok, ya.'] });
const metaOf = (page: number, total: number) => ({ current_page: page, per_page: PER_PAGE, total, last_page: Math.max(1, Math.ceil(total / PER_PAGE)) });
