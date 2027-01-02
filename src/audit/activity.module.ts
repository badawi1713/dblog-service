import { Controller, Get, Header, Inject, Injectable, Module, Query, UseGuards } from '@nestjs/common';
import { and, count, desc, eq, isNotNull, isNull, type SQL, sql } from 'drizzle-orm';
import { z } from 'zod';
import { SessionGuard } from '../auth/session.guard.js';
import { ZodPipe } from '../common/zod.pipe.js';
import { DB, type Database } from '../database/database.module.js';
import { auditLogs, boardNotes, books, categories, courses, entries, events, experiences, goals, media, projects, teamMembers } from '../database/schema.js';
import { whoOf } from './who.js';

const PER_PAGE = 30;
const TYPES = ['entry', 'category', 'book', 'course', 'project', 'experience', 'profile', 'media', 'event', 'goal', 'board_note', 'feedback', 'pokemon', 'user'] as const;

const activityQuerySchema = z.object({
  page: z.coerce.number().int().min(1).max(10_000).default(1),
  type: z.enum(TYPES).optional(),
  by: z.enum(['admin', 'pengunjung']).optional(),
});
type ActivityQuery = z.infer<typeof activityQuerySchema>;

const target = auditLogs.auditableId;
/** Nama datanya diambil saat dibaca, jadi baris log lama ikut punya nama. CASE hanya menjalankan subquery yang jenisnya cocok. */
const subject = sql<string | null>`case ${auditLogs.auditableType}
  when 'entry' then (select ${entries.title} from ${entries} where ${entries.id} = ${target})
  when 'category' then (select ${categories.name} from ${categories} where ${categories.id} = ${target})
  when 'book' then (select ${books.title} from ${books} where ${books.id} = ${target})
  when 'course' then (select ${courses.name} from ${courses} where ${courses.id} = ${target})
  when 'project' then (select ${projects.title} from ${projects} where ${projects.id} = ${target})
  when 'experience' then (select ${experiences.role} || ', ' || ${experiences.company} from ${experiences} where ${experiences.id} = ${target})
  when 'media' then (select ${media.alt} from ${media} where ${media.id} = ${target})
  when 'event' then (select ${events.title} from ${events} where ${events.id} = ${target})
  when 'goal' then (select ${goals.name} from ${goals} where ${goals.id} = ${target})
  when 'board_note' then (select left(${boardNotes.body}, 80) from ${boardNotes} where ${boardNotes.id} = ${target})
  when 'pokemon' then (select ${teamMembers.name} from ${teamMembers} where ${teamMembers.id} = ${target})
end`;

@Injectable()
export class ActivityService {
  constructor(@Inject(DB) private readonly db: Database) {}

  async list({ page, type, by }: ActivityQuery) {
    const where: SQL | undefined = and(
      type ? eq(auditLogs.auditableType, type) : undefined,
      by === 'admin' ? isNotNull(auditLogs.actorId) : by === 'pengunjung' ? isNull(auditLogs.actorId) : undefined,
    );
    const [data, [total]] = await Promise.all([
      this.db.select({
        id: auditLogs.id, action: auditLogs.action, type: auditLogs.auditableType, subject,
        actor: whoOf(auditLogs.actorId),
        by_admin: sql<boolean>`${auditLogs.actorId} is not null`,
        ip: sql<string | null>`regexp_replace(${auditLogs.ip}, '^::ffff:', '')`,
        old_values: auditLogs.oldValues, new_values: auditLogs.newValues, created_at: auditLogs.createdAt,
      }).from(auditLogs).where(where).orderBy(desc(auditLogs.createdAt), desc(auditLogs.id)).limit(PER_PAGE).offset((page - 1) * PER_PAGE),
      this.db.select({ n: count() }).from(auditLogs).where(where),
    ]);
    return { data, meta: { current_page: page, per_page: PER_PAGE, total: total!.n, last_page: Math.max(1, Math.ceil(total!.n / PER_PAGE)) } };
  }
}

/** Hanya bisa dibaca. Tidak ada endpoint untuk mengubah atau menghapus log. */
@Controller('admin/activity')
@UseGuards(SessionGuard)
export class ActivityController {
  constructor(@Inject(ActivityService) private readonly activity: ActivityService) {}

  @Get()
  @Header('Cache-Control', 'no-store')
  list(@Query(new ZodPipe(activityQuerySchema)) query: ActivityQuery) {
    return this.activity.list(query);
  }
}

@Module({ controllers: [ActivityController], providers: [ActivityService] })
export class ActivityModule {}
