import { randomUUID } from 'node:crypto';
import { mkdir, rename, rm, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { Inject, Injectable, NotFoundException } from '@nestjs/common';
import { and, eq, isNull, sql } from 'drizzle-orm';
import sharp from 'sharp';
import { type AuditContext, AuditService } from '../audit/audit.service.js';
import { DetailedException } from '../common/error.filter.js';
import { ENV, type Env } from '../config/env.js';
import { DB, type Database } from '../database/database.module.js';
import { entries, media, profile, projects } from '../database/schema.js';
import { isPublic } from '../entries/entries.repository.js';
import { isPublicProject } from '../portfolio/projects.service.js';

export const MAX_BYTES = 10 * 1024 * 1024;
const MAX_PIXELS = 40_000_000;
const MAX_WIDTH = 1600;

/** Memeriksa byte pertama, karena nama dan jenis berkas dari browser bisa dipalsukan. */
function isSupportedImage(file: Buffer): boolean {
  const ascii = (start: number, end: number) => file.subarray(start, end).toString('latin1');
  return file.subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff]))
    || ascii(1, 4) === 'PNG'
    || (ascii(0, 4) === 'RIFF' && ascii(8, 12) === 'WEBP');
}

@Injectable()
export class MediaService {
  constructor(
    @Inject(DB) private readonly db: Database,
    @Inject(ENV) private readonly env: Env,
    @Inject(AuditService) private readonly audit: AuditService,
  ) {}

  async store(file: Buffer | undefined, alt: string, ctx: AuditContext) {
    if (!file?.length) throw new DetailedException(422, { file: ['Pilih gambarnya dulu.'] });
    const { data, info } = await this.process(file);
    const name = `${randomUUID()}.webp`;
    const target = this.pathOf(name);
    await mkdir(this.env.MEDIA_DIR, { recursive: true });
    // Tulis ke nama sementara dulu, supaya berkas setengah jadi tidak pernah terbaca.
    await writeFile(`${target}.tmp`, data);
    await rename(`${target}.tmp`, target);
    try {
      return await this.db.transaction(async (tx) => {
        const [row] = await tx.insert(media).values({
          path: name, mime: 'image/webp', width: info.width, height: info.height, alt,
          createdBy: ctx.actorId, updatedBy: ctx.actorId,
        }).returning({ id: media.id, width: media.width, height: media.height, alt: media.alt });
        await this.audit.record(ctx, 'created', { type: 'media', id: row!.id }, {}, tx);
        return { ...row!, url: `/api/v1/media/${row!.id}` };
      });
    } catch (error) {
      await rm(target, { force: true });
      throw error;
    }
  }

  /** Gambar mengikuti privasi pemakainya: publik hanya kalau dipakai catatan publik, proyek publik, atau profil. */
  async find(id: string) {
    const path = `/media/${id}`;
    const [row] = await this.db.select({
      path: media.path,
      mime: media.mime,
      isPublic: sql<boolean>`exists (
        select 1 from ${entries}
        where ${isPublic} and (${entries.coverId} = ${id} or position(${path} in ${entries.bodyMd}) > 0)
      ) or exists (
        select 1 from ${projects}
        where ${isPublicProject} and (${projects.coverId} = ${id} or position(${path} in ${projects.bodyMd}) > 0)
      ) or exists (
        select 1 from ${profile} where ${profile.photoId} = ${id} or position(${path} in ${profile.aboutMd}) > 0
      )`,
    }).from(media).where(and(eq(media.id, id), isNull(media.deletedAt)));
    if (!row) throw new NotFoundException();
    return { ...row, path: this.pathOf(row.path) };
  }

  private async process(file: Buffer) {
    const invalid = new DetailedException(422, { file: ['Gambarnya harus JPEG, PNG, atau WebP yang nggak rusak, maksimal 40 megapiksel.'] });
    if (!isSupportedImage(file)) throw invalid;
    try {
      // sharp membuang semua metadata, termasuk lokasi GPS. Rotasi dari EXIF diterapkan dulu.
      return await sharp(file, { limitInputPixels: MAX_PIXELS })
        .rotate()
        .resize({ width: MAX_WIDTH, withoutEnlargement: true })
        .webp({ quality: 82 })
        .toBuffer({ resolveWithObject: true });
    } catch {
      throw invalid;
    }
  }

  private pathOf(name: string) {
    return resolve(join(this.env.MEDIA_DIR, name));
  }
}
