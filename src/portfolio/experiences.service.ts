import { ConflictException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { and, desc, eq, isNull, sql } from 'drizzle-orm';
import { type AuditContext, AuditService, changesOf, type Executor } from '../audit/audit.service.js';
import { forPublic, whoOf } from '../audit/who.js';
import { DB, type Database } from '../database/database.module.js';
import { experiences } from '../database/schema.js';
import type { CreateExperience, ReplaceExperience } from './portfolio.dto.js';

const notDeleted = isNull(experiences.deletedAt);
const columns = {
  id: experiences.id,
  company: experiences.company,
  role: experiences.role,
  started: sql<string>`to_char(${experiences.startedOn}, 'YYYY-MM')`,
  ended: sql<string | null>`to_char(${experiences.endedOn}, 'YYYY-MM')`,
  summary: experiences.summary,
  created_at: experiences.createdAt,
  created_by: whoOf(experiences.createdBy),
  updated_by: whoOf(experiences.updatedBy),
  updated_at: experiences.updatedAt,
};

const audited = ({ company, role, started, ended, summary }: Pick<CreateExperience, 'company' | 'role' | 'started' | 'ended' | 'summary'>) => ({ company, role, started, ended, summary });

@Injectable()
export class ExperiencesService {
  constructor(@Inject(DB) private readonly db: Database, @Inject(AuditService) private readonly audit: AuditService) {}

  async listPublic() {
    return (await this.list()).map(forPublic);
  }

  list() {
    // Saat diurutkan menurun, PostgreSQL menaruh NULL paling depan. Itu pas: NULL berarti masih bekerja di sana.
    return this.db.select(columns).from(experiences).where(notDeleted)
      .orderBy(desc(experiences.endedOn), desc(experiences.startedOn), desc(experiences.id)).limit(100);
  }

  async get(id: string, tx: Executor = this.db) {
    const [row] = await tx.select(columns).from(experiences).where(and(notDeleted, eq(experiences.id, id)));
    if (!row) throw new NotFoundException();
    return row;
  }

  create(input: CreateExperience, ctx: AuditContext) {
    return this.db.transaction(async (tx) => {
      const [row] = await tx.insert(experiences).values({ ...this.values(input), createdBy: ctx.actorId, updatedBy: ctx.actorId })
        .returning({ id: experiences.id });
      await this.audit.record(ctx, 'created', { type: 'experience', id: row!.id }, { new: { company: input.company, role: input.role } }, tx);
      return this.get(row!.id, tx);
    });
  }

  replace(id: string, input: ReplaceExperience, ctx: AuditContext) {
    return this.db.transaction(async (tx) => {
      await tx.select({ id: experiences.id }).from(experiences).where(eq(experiences.id, id)).for('update');
      const before = await this.get(id, tx);
      if (before.updated_at.getTime() !== new Date(input.updated_at).getTime()) throw new ConflictException();
      await tx.update(experiences).set({ ...this.values(input), updatedBy: ctx.actorId }).where(eq(experiences.id, id));
      const after = await this.get(id, tx);
      await this.audit.record(ctx, 'updated', { type: 'experience', id }, changesOf(audited(before), audited(after)), tx);
      return after;
    });
  }

  remove(id: string, ctx: AuditContext) {
    return this.db.transaction(async (tx) => {
      const rows = await tx.update(experiences).set({ deletedAt: new Date(), deletedBy: ctx.actorId })
        .where(and(eq(experiences.id, id), notDeleted)).returning({ company: experiences.company, role: experiences.role });
      if (rows.length === 0) throw new NotFoundException();
      await this.audit.record(ctx, 'deleted', { type: 'experience', id }, { old: rows[0]! }, tx);
    });
  }

  private values(input: CreateExperience) {
    return {
      company: input.company, role: input.role, summary: input.summary,
      startedOn: `${input.started}-01`, endedOn: input.ended ? `${input.ended}-01` : null,
    };
  }
}
