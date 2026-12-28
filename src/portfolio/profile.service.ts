import { ConflictException, Inject, Injectable } from '@nestjs/common';
import { and, eq, isNull, sql } from 'drizzle-orm';
import { type AuditContext, AuditService, changesOf, type Executor } from '../audit/audit.service.js';
import { forPublic, whoOf } from '../audit/who.js';
import { DB, type Database } from '../database/database.module.js';
import { media, profile } from '../database/schema.js';
import { assertImage } from '../media/assert-image.js';
import type { ProfileInput } from './portfolio.dto.js';
import { zodiacOf } from './zodiac.js';

type Profile = NonNullable<Awaited<ReturnType<ProfileService['get']>>>;
const audited = ({ name, headline, greeting, favorite, intro, about_md, skills, links, photo, birth_date, passport_badge, passport_shows }: Profile) => ({
  name, headline, greeting, favorite, intro, about_md, skills, links, photo_id: photo?.id ?? null, birth_date, passport_badge, passport_shows,
});

@Injectable()
export class ProfileService {
  constructor(@Inject(DB) private readonly db: Database, @Inject(AuditService) private readonly audit: AuditService) {}

  /** Untuk pengunjung: tanggal lahirnya tidak ikut, dan umur atau bulannya hanya kalau dipilih tampil. Hari dan bulannya tampil sebagai ulang tahun di kalender Mading. */
  async getPublic() {
    const row = await this.get();
    if (!row) return null;
    const { birth_date: date, age, ...visible } = row;
    const shows = row.passport_shows;
    return forPublic({ ...visible, age: shows === 'umur' ? age : null, month: date && shows === 'bulan' ? Number(date.slice(5, 7)) : null });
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
      passport_badge: profile.passportBadge,
      passport_shows: profile.passportShows,
      // Hari ini dihitung menurut WIB, supaya umurnya bertambah tepat di tengah malam.
      age: sql<number | null>`extract(year from age((now() at time zone 'Asia/Jakarta')::date, ${profile.birthDate}))::int`,
      created_at: profile.createdAt,
      updated_by: whoOf(profile.updatedBy),
      updated_at: profile.updatedAt,
    }).from(profile).leftJoin(media, and(eq(media.id, profile.photoId), isNull(media.deletedAt)));
    return row ? { ...row, zodiac: row.birth_date ? zodiacOf(row.birth_date) : null } : null;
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
        skills: input.skills, links: input.links, photoId: input.photo_id, birthDate: input.birth_date, passportBadge: input.passport_badge, passportShows: input.passport_shows, updatedBy: ctx.actorId,
      };
      if (before) await tx.update(profile).set(values);
      else await tx.insert(profile).values(values);
      const after = (await this.get(tx))!;
      if (before) await this.audit.record(ctx, 'updated', { type: 'profile', id: null }, changesOf(audited(before), audited(after), ['birth_date']), tx);
      else await this.audit.record(ctx, 'created', { type: 'profile', id: null }, { new: { name: input.name } }, tx);
      return after;
    });
  }
}
