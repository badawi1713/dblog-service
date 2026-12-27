import { ConflictException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { and, eq, isNull } from 'drizzle-orm';
import { type AuditContext, AuditService, type Executor } from '../audit/audit.service.js';
import { DetailedException } from '../common/error.filter.js';
import { DB, type Database } from '../database/database.module.js';
import { entries, media } from '../database/schema.js';
import type { AdminListQuery, CreateEntry, PublicListQuery, UpdateEntry } from './entries.dto.js';
import { EntriesRepository, type ListFilter } from './entries.repository.js';
import { nextFreeSlug, slugify } from './slug.js';

const AUDITED = ['title', 'slug', 'category', 'status', 'entry_date'] as const;

@Injectable()
export class EntriesService {
  constructor(
    @Inject(DB) private readonly db: Database,
    @Inject(EntriesRepository) private readonly repo: EntriesRepository,
    @Inject(AuditService) private readonly audit: AuditService,
  ) {}

  listPublic(query: PublicListQuery) {
    return this.paginate({ ...query, status: 'publik' });
  }

  listAdmin(query: AdminListQuery) {
    return this.paginate(query);
  }

  async getPublic(slug: string) {
    return this.found(await this.repo.findPublicBySlug(slug));
  }

  async getAdmin(id: string) {
    return this.found(await this.repo.findById(id));
  }

  create(input: CreateEntry, ctx: AuditContext) {
    return this.db.transaction(async (tx) => {
      await this.checkCover(input.cover_id, tx);
      const [row] = await tx.insert(entries).values({
        title: input.title,
        slug: await this.pickSlug(input.slug, input.title, null, tx),
        excerpt: input.excerpt,
        bodyMd: input.body_md,
        category: input.category,
        status: input.status,
        entryDate: input.entry_date,
        publishedAt: input.status === 'publik' ? new Date() : null,
        coverId: input.cover_id,
        createdBy: ctx.actorId,
        updatedBy: ctx.actorId,
      }).returning({ id: entries.id });
      await this.repo.setTags(row!.id, input.tags, tx);
      const saved = this.found(await this.repo.findById(row!.id, tx));
      await this.audit.record(ctx, 'created', { type: 'entry', id: saved.id }, { new: { title: saved.title, status: saved.status } }, tx);
      return saved;
    });
  }

  update(id: string, input: UpdateEntry, ctx: AuditContext) {
    return this.db.transaction(async (tx) => {
      // FOR UPDATE menahan baris ini sampai transaksi selesai, jadi pemeriksaan versi di bawah tidak bisa didahului.
      await tx.select({ id: entries.id }).from(entries).where(eq(entries.id, id)).for('update');
      const before = this.found(await this.repo.findById(id, tx));
      if (before.updated_at.getTime() !== new Date(input.updated_at).getTime()) throw new ConflictException();
      if (input.cover_id !== undefined) await this.checkCover(input.cover_id, tx);

      // Slug yang pernah terbit tidak ikut berubah saat judul diganti, supaya tautan lama tetap hidup.
      const renamed = input.title !== undefined && input.title !== before.title && !before.published_at;
      const slug = input.slug !== undefined || renamed
        ? await this.pickSlug(input.slug, input.title ?? before.title, id, tx)
        : undefined;
      await tx.update(entries).set({
        title: input.title,
        slug,
        excerpt: input.excerpt,
        bodyMd: input.body_md,
        category: input.category,
        status: input.status,
        entryDate: input.entry_date,
        coverId: input.cover_id,
        publishedAt: input.status === 'publik' && !before.published_at ? new Date() : undefined,
        updatedBy: ctx.actorId,
      }).where(eq(entries.id, id));
      if (input.tags) await this.repo.setTags(id, input.tags, tx);

      const after = this.found(await this.repo.findById(id, tx));
      const changed = AUDITED.filter((key) => before[key] !== after[key]);
      const pick = (row: typeof after) => Object.fromEntries(changed.map((key) => [key, row[key]]));
      await this.audit.record(ctx, 'updated', { type: 'entry', id }, { old: pick(before), new: pick(after) }, tx);
      return after;
    });
  }

  remove(id: string, ctx: AuditContext) {
    return this.db.transaction(async (tx) => {
      const rows = await tx.update(entries).set({ deletedAt: new Date(), deletedBy: ctx.actorId })
        .where(and(eq(entries.id, id), isNull(entries.deletedAt))).returning({ title: entries.title });
      if (rows.length === 0) throw new NotFoundException();
      await this.audit.record(ctx, 'deleted', { type: 'entry', id }, { old: rows[0]! }, tx);
    });
  }

  private async paginate(filter: ListFilter) {
    const { rows, total } = await this.repo.list(filter);
    return {
      data: rows,
      meta: { current_page: filter.page, per_page: filter.per_page, total, last_page: Math.max(1, Math.ceil(total / filter.per_page)) },
    };
  }

  private async pickSlug(requested: string | undefined, title: string, id: string | null, tx: Executor) {
    const base = requested ?? slugify(title);
    const taken = await this.repo.takenSlugs(base, id, tx);
    // Slug yang diketik sendiri tidak diam-diam diganti.
    if (requested && taken.has(requested)) throw new DetailedException(422, { slug: ['Slug ini sudah dipakai catatan lain.'] });
    return nextFreeSlug(base, taken);
  }

  private async checkCover(coverId: string | null, tx: Executor) {
    if (!coverId) return;
    const rows = await tx.select({ id: media.id }).from(media).where(and(eq(media.id, coverId), isNull(media.deletedAt)));
    if (rows.length === 0) throw new DetailedException(422, { cover_id: ['Gambar sampul tidak ditemukan.'] });
  }

  private found<T>(row: T | null): T {
    if (!row) throw new NotFoundException();
    return row;
  }
}
