import { randomUUID } from 'node:crypto';
import { access, mkdir, rename, rm, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { HttpException, Inject, Injectable, NotFoundException, PayloadTooLargeException } from '@nestjs/common';
import { and, eq, isNull, sql } from 'drizzle-orm';
import sharp from 'sharp';
import { type AuditContext, AuditService, type Executor } from '../audit/audit.service.js';
import { DetailedException } from '../common/error.filter.js';
import { ENV, type Env } from '../config/env.js';
import { DB, type Database } from '../database/database.module.js';
import { boardNotes, books, entries, goals, media, profile, projects } from '../database/schema.js';
import { isPublic } from '../entries/entries.repository.js';
import { isPublicProject } from '../portfolio/projects.service.js';
import { fitsInMemory, GIF_LIMITS, gifFits, isGif, processImage } from './image-work.js';

export const MAX_BYTES = 10 * 1024 * 1024;
interface Limits { width: number; megapixels: number; queue: number; gif?: boolean; photoBytes?: number }
/** `queue`: berapa gambar yang boleh antre sebelum yang berikutnya ditolak. */
const ADMIN_LIMITS: Limits = { width: 1600, megapixels: 40, queue: 20 };
/** Ukuran kecil untuk galeri dan layar HP. Daftarnya tetap, supaya orang luar tidak bisa meminta server membuat ukuran sembarangan. */
export const VARIANT_WIDTHS = [480, 960] as const;
// smartSubsample menjaga tepi garis berwarna tetap tajam, penting untuk gambar tangan.
const WEBP = { quality: 82, smartSubsample: true, effort: 6 } as const;

const variantPath = (original: string, kind: number | 'diam') => original.replace(/\.webp$/, `-${kind}.webp`);

/** Memeriksa byte pertama, karena nama dan jenis berkas dari browser bisa dipalsukan. */
function isSupportedImage(file: Buffer): boolean {
  const ascii = (start: number, end: number) => file.subarray(start, end).toString('latin1');
  return file.subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff]))
    // Delapan byte penuh, karena SVG yang diawali `<PNG:` juga memuat huruf PNG di tempat yang sama.
    || file.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))
    || (ascii(0, 4) === 'RIFF' && ascii(8, 12) === 'WEBP');
}

const running = new Map<string, Promise<string>>();

@Injectable()
export class MediaService {
  constructor(
    @Inject(DB) private readonly db: Database,
    @Inject(ENV) private readonly env: Env,
    @Inject(AuditService) private readonly audit: AuditService,
  ) {}

  async store(file: Buffer | undefined, alt: string, ctx: AuditContext) {
    if (!file?.length) throw new DetailedException(422, { file: ['Pilih gambarnya dulu.'] });
    const { values, discard } = await this.prepare(file, ADMIN_LIMITS);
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
  async prepare(file: Buffer, limits: Limits) {
    const { data, info } = limits.gif && isGif(file) ? await this.processGif(file, limits.queue) : await this.process(file, limits);
    const name = `${randomUUID()}.webp`;
    const target = this.pathOf(name);
    await mkdir(this.env.MEDIA_DIR, { recursive: true });
    // Tulis ke nama sementara dulu, supaya berkas setengah jadi tidak pernah terbaca.
    await writeFile(`${target}.tmp`, data);
    await rename(`${target}.tmp`, target);
    return { values: { path: name, mime: 'image/webp', width: info.width, height: info.pageHeight ?? info.height, animated: (info.pages ?? 1) > 1 }, discard: () => rm(target, { force: true }) };
  }

  async insert(values: { path: string; mime: string; width: number; height: number; animated: boolean }, alt: string, ctx: AuditContext, tx: Executor) {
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
      await Promise.all([file, variantPath(file, 'diam'), ...VARIANT_WIDTHS.map((width) => variantPath(file, width))].map((path) => rm(path, { force: true })));
    };
  }

  /** Penulis catatan papan boleh melihat gambarnya sendiri sebelum disetujui. */
  async belongsTo(id: string, ownerHash: string) {
    const rows = await this.db.select({ id: boardNotes.id }).from(boardNotes)
      .where(and(eq(boardNotes.imageId, id), eq(boardNotes.ownerHash, ownerHash), isNull(boardNotes.deletedAt))).limit(1);
    return rows.length > 0;
  }

  /** Gambar mengikuti privasi pemakainya: publik hanya kalau dipakai catatan publik, buku di catatan publik, proyek publik, profil, target beli yang tampil, atau catatan papan yang sudah disetujui. */
  async find(id: string) {
    const path = `/media/${id}`;
    const [row] = await this.db.select({
      path: media.path,
      mime: media.mime,
      width: media.width,
      animated: media.animated,
      isPublic: sql<boolean>`exists (
        select 1 from ${entries}
        where ${isPublic} and (${entries.coverId} = ${id} or position(${path} in ${entries.bodyMd}) > 0)
      ) or exists (
        select 1 from ${entries} where ${isPublic} and ${entries.bookId} in (select b.id from ${books} b where b.cover_id = ${id})
      ) or exists (
        select 1 from ${projects}
        where ${isPublicProject} and (${projects.coverId} = ${id} or position(${path} in ${projects.bodyMd}) > 0)
      ) or exists (
        select 1 from ${goals} where ${goals.coverId} = ${id} and ${goals.isPublic} and ${goals.deletedAt} is null
      ) or exists (
        select 1 from ${profile} where ${profile.photoId} = ${id} or position(${path} in ${profile.aboutMd}) > 0
      ) or exists (
        select 1 from ${boardNotes} where ${boardNotes.imageId} = ${id} and ${boardNotes.status} = 'tampil' and ${boardNotes.deletedAt} is null
      )`,
    }).from(media).where(and(eq(media.id, id), isNull(media.deletedAt)));
    if (!row) throw new NotFoundException();
    return { ...row, path: this.pathOf(row.path) };
  }

  /** Dibuat saat pertama kali diminta lalu disimpan. Panggil setelah izinnya diperiksa, karena membuatnya memakan tenaga server. */
  async resized(image: { path: string; width: number }, width: number | undefined): Promise<string> {
    if (!width || width >= image.width) return image.path;
    return this.variant(image.path, width, width);
  }

  /** Frame pertama GIF, untuk pengunjung yang menjeda animasi atau mengurangi gerakan. */
  async still(image: { path: string; width: number; animated: boolean }): Promise<string> {
    return image.animated ? this.variant(image.path, 'diam', image.width) : image.path;
  }

  private async variant(original: string, kind: number | 'diam', width: number): Promise<string> {
    const target = variantPath(original, kind);
    if (await access(target).then(() => true, () => false)) return target;
    // Permintaan yang sama dan bersamaan menunggu satu pekerjaan.
    const job = running.get(target) ?? this.createVariant(original, target, width).finally(() => running.delete(target));
    running.set(target, job);
    return job;
  }

  private async createVariant(original: string, target: string, width: number) {
    const draft = `${target}.${randomUUID()}.tmp`;
    try {
      await processImage(ADMIN_LIMITS.queue, (limit) => limit(sharp(original).resize({ width }).webp(WEBP)).toFile(draft));
      await rename(draft, target);
      return target;
    } catch {
      // Gambar asli tetap bisa dikirim walau ukuran kecilnya gagal dibuat.
      await rm(draft, { force: true });
      return original;
    }
  }

  private async process(file: Buffer, { width, megapixels, queue, gif, photoBytes }: Limits) {
    if (photoBytes && file.length > photoBytes) throw new PayloadTooLargeException();
    const invalid = new DetailedException(422, { file: [`Gambarnya harus JPEG, PNG, ${gif ? 'WebP, atau GIF' : 'atau WebP'} yang nggak rusak, maksimal ${megapixels} megapiksel.`] });
    if (!isSupportedImage(file)) throw invalid;
    const maxPixels = megapixels * 1_000_000;
    try {
      if (!await fitsInMemory(file, maxPixels)) throw invalid;
      // sharp membuang semua metadata, termasuk lokasi GPS. Rotasi dari EXIF diterapkan dulu.
      return await processImage(queue, (limit) => limit(sharp(file, { limitInputPixels: maxPixels })
        .rotate()
        .resize({ width, withoutEnlargement: true })
        .webp(WEBP))
        .toBuffer({ resolveWithObject: true }));
    } catch (error) {
      throw error instanceof HttpException ? error : invalid;
    }
  }

  private async processGif(file: Buffer, queue: number) {
    const tooLong = new DetailedException(422, { file: ['GIF-nya kepanjangan atau kebesaran. Coba yang lebih pendek atau lebih kecil, ya.'] });
    try {
      if (!await gifFits(file)) throw tooLong;
      const result = await processImage(queue, (limit) => limit(sharp(file, { animated: true, limitInputPixels: GIF_LIMITS.pixels })
        .resize({ width: GIF_LIMITS.width, withoutEnlargement: true })
        .webp({ quality: 65, effort: 2 }))
        .toBuffer({ resolveWithObject: true }));
      if (result.data.length > GIF_LIMITS.savedBytes) throw tooLong;
      return result;
    } catch (error) {
      throw error instanceof HttpException ? error : new DetailedException(422, { file: ['GIF-nya rusak atau terlalu besar. Coba yang lain, ya.'] });
    }
  }

  private pathOf(name: string) {
    return resolve(join(this.env.MEDIA_DIR, name));
  }
}
