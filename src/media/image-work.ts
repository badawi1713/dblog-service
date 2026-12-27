import { HttpException } from '@nestjs/common';
import sharp, { type Metadata, type Sharp } from 'sharp';

// Pembaca format lain (SVG, TIFF, GIF, dan seterusnya) dimatikan, jadi berkas yang menyamar tidak pernah dibuka.
sharp.block({ operation: ['VipsForeignLoad'] });
sharp.unblock({ operation: ['VipsForeignLoadJpeg', 'VipsForeignLoadPng', 'VipsForeignLoadWebp'] });

/** Server produksi memberi API 640 MB. Diukur: gambar di batas ini memakan paling banyak sekitar 400 MB. */
const MAX_UNPACKED_BYTES = 250_000_000;
const SECONDS_PER_IMAGE = 20;

/** Perkiraan memori untuk membuka gambar utuh. JPEG dan PNG biasa dibaca baris demi baris, jadi hampir gratis. */
export function unpackedBytes({ format, width, height, channels, depth, isProgressive, orientation }: Metadata): number {
  const frame = width * height * channels * (depth === 'ushort' ? 2 : 1);
  const rotated = (orientation ?? 1) > 1 ? frame : 0;
  if (format === 'webp') return width * height * 4 + rotated;
  if (format === 'png') return (isProgressive || depth === 'ushort' ? frame * 2 : 0) + rotated;
  if (format === 'jpeg') return (isProgressive ? frame * 2 : 0) + rotated;
  return Number.POSITIVE_INFINITY;
}

/** Dibaca dari kepala berkas saja, sebelum gambarnya dibuka. */
export async function fitsInMemory(file: Buffer, maxPixels: number): Promise<boolean> {
  return unpackedBytes(await sharp(file, { limitInputPixels: maxPixels }).metadata()) <= MAX_UNPACKED_BYTES;
}

let waiting = 0;
let last: Promise<unknown> = Promise.resolve();

/**
 * Satu gambar pada satu waktu, dan paling lama 20 detik. Kalau yang antre sudah `maxWaiting`, langsung ditolak dengan 503.
 * Pengunjung diberi batas lebih kecil daripada admin, supaya tidak bisa memenuhi antreannya.
 */
export async function processImage<T>(maxWaiting: number, work: (limit: (image: Sharp) => Sharp) => Promise<T>): Promise<T> {
  if (waiting >= maxWaiting) throw new HttpException('antrean gambar penuh', 503);
  waiting += 1;
  const result = last.then(() => work((image) => image.timeout({ seconds: SECONDS_PER_IMAGE })));
  last = result.catch(() => undefined).then(() => { waiting -= 1; });
  return result;
}
