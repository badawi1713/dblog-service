import { randomUUID } from 'node:crypto';
import { access, mkdir, rename, rm, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { Inject, Injectable, NotFoundException } from '@nestjs/common';
import { and, eq, isNull, sql } from 'drizzle-orm';
import sharp from 'sharp';
import { type AuditContext, AuditService, type Executor } from '../audit/audit.service.js';
import { DetailedException } from '../common/error.filter.js';
import { ENV, type Env } from '../config/env.js';
import { DB, type Database } from '../database/database.module.js';
import { boardNotes, entries, media, profile, projects } from '../database/schema.js';
import { isPublic } from '../entries/entries.repository.js';
import { isPublicProject } from '../portfolio/projects.service.js';

export const MAX_BYTES = 10 * 1024 * 1024;
const MAX_PIXELS = 40_000_000;
// PNG interlaced atau 16-bit harus dibuka utuh di memori: berkas 500 KB bisa memakan lebih dari 448 MB dan mematikan API.
const MAX_UNPACKED_PNG = 64_000_000;
const MAX_WIDTH = 1600;
/** Ukuran kecil untuk galeri dan layar HP. Daftarnya tetap, supaya orang luar tidak bisa meminta server membuat ukuran sembarangan. */
export const VARIANT_WIDTHS = [480, 960] as const;
// smartSubsample menjaga tepi garis berwarna tetap tajam, penting untuk gambar tangan.
const WEBP = { quality: 82, smartSubsample: true, effort: 6 } as const;

const variantPath = (original: string, width: number) => original.replace(/\.webp$/, `-${width}.webp`);

/** Memeriksa byte pertama, karena nama dan jenis berkas dari browser bisa dipalsukan. */
function isSupportedImage(file: Buffer): boolean {
  const ascii = (start: number, end: number) => file.subarray(start, end).toString('latin1');
  return file.subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff]))
    || ascii(1, 4) === 'PNG'
    || (ascii(0, 4) === 'RIFF' && ascii(8, 12) === 'WEBP');
}

/** Satu gambar pada satu waktu, karena beberapa gambar besar sekaligus bisa menghabiskan memori server. */
let queue: Promise<unknown> = Promise.resolve();
function oneAtATime<T>(work: () => Promise<T>): Promise<T> {
  const result = queue.then(work);
  queue = result.catch(() => undefined);
  return result;
}

/** Dibaca dari kepala berkas saja, sebelum gambarnya dibuka. */
async function isTooHeavy(file: Buffer): Promise<boolean> {
  const { format, width, height, channels, depth, isProgressive } = await sharp(file, { limitInputPixels: MAX_PIXELS }).metadata();
  const wide = depth === 'ushort';
  return format === 'png' && Boolean(isProgressive || wide) && width * height * channels * (wide ? 2 : 1) > MAX_UNPACKED_PNG;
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
    const { values, discard } = await this.prepare(file, MAX_WIDTH);
    try {
      return await this.db.transaction(async (tx) => {
        const row = await this.insert(values, alt, ctx, tx);
        await this.audit.record(ctx, 'created', { type: 'media', id: row.id }, { new: { alt } }, tx);
        return { ...row, url: `/api/v1/media/${row.id}` };
      });
    } catch (error) {
      await discard();
      throw error;
    }
  }

  /** Mengecilkan dan menulis berkasnya. Pemanggil menyimpan barisnya di transaksi sendiri, dan memanggil `discard` kalau batal. */
  async prepare(file: Buffer, maxWidth: number) {
    const { data, info } = await this.process(file, maxWidth);
    const name = `${randomUUID()}.webp`;
    const target = this.pathOf(name);
    await mkdir(this.env.MEDIA_DIR, { recursive: true });
    // Tulis ke nama sementara dulu, supaya berkas setengah jadi tidak pernah terbaca.
    await writeFile(`${target}.tmp`, data);
    await rename(`${target}.tmp`, target);
    return { values: { path: name, mime: 'image/webp', width: info.width, height: info.height }, discard: () => rm(target, { force: true }) };
  }

  async insert(values: { path: string; mime: string; width: number; height: number }, alt: string, ctx: AuditContext, tx: Executor) {
    const [row] = await tx.insert(media).values({ ...values, alt, createdBy: ctx.actorId, updatedBy: ctx.actorId })
      .returning({ id: media.id, width: media.width, height: media.height, alt: media.alt });
    return row!;
  }

  /** Mengembalikan fungsi penghapus berkas, untuk dijalankan setelah transaksinya selesai. */
  async retire(id: string, ctx: AuditContext, tx: Executor) {
    const [row] = await tx.update(media).set({ deletedAt: new Date(), deletedBy: ctx.actorId }).where(eq(media.id, id)).returning({ path: media.path });
    return async () => {
      if (!row) return;
      const file = this.pathOf(row.path);
      await Promise.all([file, ...VARIANT_WIDTHS.map((width) => variantPath(file, width))].map((path) => rm(path, { force: true })));
    };
  }

  /** Penulis catatan papan boleh melihat gambarnya sendiri sebelum disetujui. */
  async belongsTo(id: string, ownerHash: string) {
    const rows = await this.db.select({ id: boardNotes.id }).from(boardNotes)
      .where(and(eq(boardNotes.imageId, id), eq(boardNotes.ownerHash, ownerHash), isNull(boardNotes.deletedAt))).limit(1);
    return rows.length > 0;
  }

  /** Gambar mengikuti privasi pemakainya: publik hanya kalau dipakai catatan publik, proyek publik, profil, atau catatan papan yang sudah disetujui. */
  async find(id: string, width?: number) {
    const path = `/media/${id}`;
    const [row] = await this.db.select({
      path: media.path,
      mime: media.mime,
      width: media.width,
      isPublic: sql<boolean>`exists (
        select 1 from ${entries}
        where ${isPublic} and (${entries.coverId} = ${id} or position(${path} in ${entries.bodyMd}) > 0)
      ) or exists (
        select 1 from ${projects}
        where ${isPublicProject} and (${projects.coverId} = ${id} or position(${path} in ${projects.bodyMd}) > 0)
      ) or exists (
        select 1 from ${profile} where ${profile.photoId} = ${id} or position(${path} in ${profile.aboutMd}) > 0
      ) or exists (
        select 1 from ${boardNotes} where ${boardNotes.imageId} = ${id} and ${boardNotes.status} = 'tampil' and ${boardNotes.deletedAt} is null
      )`,
    }).from(media).where(and(eq(media.id, id), isNull(media.deletedAt)));
    if (!row) throw new NotFoundException();
    const file = this.pathOf(row.path);
    return { ...row, path: width && width < row.width ? await this.variant(file, width) : file };
  }

  /** Dibuat saat pertama kali diminta lalu disimpan, jadi gambar lama ikut mendapat ukuran kecil. */
  private async variant(original: string, width: number) {
    const target = variantPath(original, width);
    if (await access(target).then(() => true, () => false)) return target;
    const draft = `${target}.${randomUUID()}.tmp`;
    try {
      await oneAtATime(() => sharp(original).resize({ width }).webp(WEBP).toFile(draft));
      await rename(draft, target);
      return target;
    } catch {
      // Gambar asli tetap bisa dikirim walau ukuran kecilnya gagal dibuat.
      await rm(draft, { force: true });
      return original;
    }
  }

  private async process(file: Buffer, maxWidth: number) {
    const invalid = new DetailedException(422, { file: ['Gambarnya harus JPEG, PNG, atau WebP yang nggak rusak, maksimal 40 megapiksel.'] });
    if (!isSupportedImage(file)) throw invalid;
    try {
      // sharp membuang semua metadata, termasuk lokasi GPS. Rotasi dari EXIF diterapkan dulu.
      if (await isTooHeavy(file)) throw invalid;
      return await oneAtATime(() => sharp(file, { limitInputPixels: MAX_PIXELS })
        .rotate()
        .resize({ width: maxWidth, withoutEnlargement: true })
        .webp(WEBP)
        .toBuffer({ resolveWithObject: true }));
    } catch {
      throw invalid;
    }
  }

  private pathOf(name: string) {
    return resolve(join(this.env.MEDIA_DIR, name));
  }
}
