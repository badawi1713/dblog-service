import { ConflictException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { and, asc, desc, eq, isNull, ne, or, type SQL, sql } from 'drizzle-orm';
import { type AuditContext, AuditService, changesOf, type Executor } from '../audit/audit.service.js';
import { forPublic, whoOf } from '../audit/who.js';
import { DB, type Database } from '../database/database.module.js';
import { media, projects } from '../database/schema.js';
import { nextFreeSlug, toSlug } from '../entries/slug.js';
import { assertImage } from '../media/assert-image.js';
import type { CreateProject, ReplaceProject } from './portfolio.dto.js';

const notDeleted = isNull(projects.deletedAt);
/** Satu-satunya definisi "proyek boleh dilihat publik". Dipakai juga saat memutuskan akses gambar. */
export const isPublicProject = and(eq(projects.status, 'publik'), notDeleted)!;

const summary = {
  id: projects.id,
  title: projects.title,
  slug: projects.slug,
  summary: projects.summary,
  role: projects.role,
  year: projects.year,
  stack: projects.stack,
  url: projects.url,
  repo_url: projects.repoUrl,
  status: projects.status,
  position: projects.position,
  published_at: projects.publishedAt,
  created_at: projects.createdAt,
  created_by: whoOf(projects.createdBy),
  updated_by: whoOf(projects.updatedBy),
  updated_at: projects.updatedAt,
  cover: { id: media.id, width: media.width, height: media.height, alt: media.alt },
};
const detail = { ...summary, body_md: projects.bodyMd };
const liveCover = and(eq(media.id, projects.coverId), isNull(media.deletedAt));

type Project = Awaited<ReturnType<ProjectsService['getAdmin']>>;
const audited = ({ title, slug, summary: short, role, year, stack, url, repo_url, status, position, cover, body_md }: Project) => ({
  title, slug, summary: short, role, year, stack, url, repo_url, status, position, cover_id: cover?.id ?? null, body_md,
});

@Injectable()
export class ProjectsService {
  constructor(@Inject(DB) private readonly db: Database, @Inject(AuditService) private readonly audit: AuditService) {}

  async listPublic() {
    return (await this.list(isPublicProject)).map(forPublic);
  }

  listAdmin() {
    return this.list(notDeleted);
  }

  private list(where: SQL) {
    // id di akhir membuat urutan selalu sama walau posisi dan tahunnya kembar.
    return this.db.select(summary).from(projects).leftJoin(media, liveCover)
      .where(where)
      .orderBy(asc(projects.position), desc(projects.year), desc(projects.id)).limit(200);
  }

  async getPublic(slug: string) {
    const [row] = await this.db.select(detail).from(projects).leftJoin(media, liveCover)
      .where(and(isPublicProject, eq(projects.slug, slug)));
    if (!row) throw new NotFoundException();
    return forPublic(row);
  }

  async getAdmin(id: string, tx: Executor = this.db) {
    const [row] = await tx.select(detail).from(projects).leftJoin(media, liveCover).where(and(notDeleted, eq(projects.id, id)));
    if (!row) throw new NotFoundException();
    return row;
  }

  create(input: CreateProject, ctx: AuditContext) {
    return this.db.transaction(async (tx) => {
      await assertImage(input.cover_id, 'cover_id', tx);
      const [row] = await tx.insert(projects).values({
        ...this.columns(input),
        slug: await this.pickSlug(input.title, null, tx),
        publishedAt: input.status === 'publik' ? new Date() : null,
        createdBy: ctx.actorId,
        updatedBy: ctx.actorId,
      }).returning({ id: projects.id });
      await this.audit.record(ctx, 'created', { type: 'project', id: row!.id }, { new: { title: input.title, status: input.status } }, tx);
      return this.getAdmin(row!.id, tx);
    });
  }

  replace(id: string, input: ReplaceProject, ctx: AuditContext) {
    return this.db.transaction(async (tx) => {
      await tx.select({ id: projects.id }).from(projects).where(eq(projects.id, id)).for('update');
      const before = await this.getAdmin(id, tx);
      if (before.updated_at.getTime() !== new Date(input.updated_at).getTime()) throw new ConflictException();
      await assertImage(input.cover_id, 'cover_id', tx);
      // Sama seperti catatan: alamat yang pernah terbit tidak berubah.
      const renamed = input.title !== before.title && !before.published_at;
      await tx.update(projects).set({
        ...this.columns(input),
        slug: renamed ? await this.pickSlug(input.title, id, tx) : undefined,
        publishedAt: input.status === 'publik' && !before.published_at ? new Date() : undefined,
        updatedBy: ctx.actorId,
      }).where(eq(projects.id, id));
      const after = await this.getAdmin(id, tx);
      await this.audit.record(ctx, 'updated', { type: 'project', id }, changesOf(audited(before), audited(after)), tx);
      return after;
    });
  }

  remove(id: string, ctx: AuditContext) {
    return this.db.transaction(async (tx) => {
      const rows = await tx.update(projects).set({ deletedAt: new Date(), deletedBy: ctx.actorId })
        .where(and(eq(projects.id, id), notDeleted)).returning({ title: projects.title });
      if (rows.length === 0) throw new NotFoundException();
      await this.audit.record(ctx, 'deleted', { type: 'project', id }, { old: rows[0]! }, tx);
    });
  }

  private columns(input: CreateProject) {
    return {
      title: input.title, summary: input.summary, role: input.role, year: input.year, stack: input.stack,
      url: input.url, repoUrl: input.repo_url, bodyMd: input.body_md, status: input.status,
      position: input.position, coverId: input.cover_id,
    };
  }

  private async pickSlug(title: string, exceptId: string | null, tx: Executor) {
    const base = toSlug(title) || 'proyek';
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext('projects.slug'))`);
    const rows = await tx.select({ slug: projects.slug }).from(projects).where(and(
      notDeleted,
      or(eq(projects.slug, base), sql`${projects.slug} ~ ${`^${base}-[0-9]+$`}`),
      exceptId ? ne(projects.id, exceptId) : undefined,
    ));
    return nextFreeSlug(base, new Set(rows.map((row) => row.slug)));
  }
}
