import { ConflictException, Inject, Injectable } from '@nestjs/common';
import { and, eq, isNull, sql } from 'drizzle-orm';
import { type AuditContext, AuditService, type Executor } from '../audit/audit.service.js';
import { DB, type Database } from '../database/database.module.js';
import { media, profile } from '../database/schema.js';
import { assertImage } from '../media/assert-image.js';
import type { ProfileInput } from './portfolio.dto.js';

@Injectable()
export class ProfileService {
  constructor(@Inject(DB) private readonly db: Database, @Inject(AuditService) private readonly audit: AuditService) {}

  /** Untuk pengunjung: umurnya ada, tanggal lahirnya tidak. */
  async getPublic() {
    const row = await this.get();
    if (!row) return null;
    const { birth_date: _, ...visible } = row;
    return visible;
  }

  /** null berarti pemilik belum mengisi profil. Itu keadaan wajar, bukan 404. */
  async get(tx: Executor = this.db) {
    const [row] = await tx.select({
      name: profile.name,
      headline: profile.headline,
      greeting: profile.greeting,
      favorite: profile.favorite,
      intro: profile.intro,
      about_md: profile.aboutMd,
      skills: profile.skills,
      links: profile.links,
      photo: { id: media.id, width: media.width, height: media.height, alt: media.alt },
      birth_date: profile.birthDate,
      // Hari ini dihitung menurut WIB, supaya umurnya bertambah tepat di tengah malam.
      age: sql<number | null>`extract(year from age((now() at time zone 'Asia/Jakarta')::date, ${profile.birthDate}))::int`,
      updated_at: profile.updatedAt,
    }).from(profile).leftJoin(media, and(eq(media.id, profile.photoId), isNull(media.deletedAt)));
    return row ?? null;
  }

  save(input: ProfileInput, ctx: AuditContext) {
    return this.db.transaction(async (tx) => {
      // Baris pertama belum ada untuk dikunci dengan FOR UPDATE, jadi dipakai kunci bernama.
      await tx.execute(sql`select pg_advisory_xact_lock(hashtext('profile'))`);
      const before = await this.get(tx);
      const seen = input.updated_at === null ? null : new Date(input.updated_at).getTime();
      if ((before?.updated_at.getTime() ?? null) !== seen) throw new ConflictException();
      await assertImage(input.photo_id, 'photo_id', tx);
      const values = {
        name: input.name, headline: input.headline, greeting: input.greeting, favorite: input.favorite, intro: input.intro, aboutMd: input.about_md,
        skills: input.skills, links: input.links, photoId: input.photo_id, birthDate: input.birth_date, updatedBy: ctx.actorId,
      };
      if (before) await tx.update(profile).set(values);
      else await tx.insert(profile).values(values);
      await this.audit.record(ctx, before ? 'updated' : 'created', { type: 'profile', id: null }, { new: { name: input.name } }, tx);
      return (await this.get(tx))!;
    });
  }
}
