import { fileURLToPath } from 'node:url';
import sharp, { type OverlayOptions } from 'sharp';

// Dari src/ maupun dist/, folder assets ada dua tingkat di atas.
const asset = (name: string) => fileURLToPath(new URL(`../../assets/${name}`, import.meta.url));
export const LEFT = 72;
export const TOP = 148;
export const FULL_WIDTH = 1056;
export const INK = '#4b3a2b';
export const MUTED = '#6b5a48';
/** Antrean gambar dipakai bersama. Bagian pengunjung dibuat kecil, supaya unggahan admin tidak tertahan. */
export const QUEUE = 5;
const KEEP = 40;

/** Emoji dibuang karena server tidak punya fontnya, dan tanda markup dimatikan karena teksnya dibaca Pango. */
export function cardText(text: string, max: number): string {
  const clean = text.replace(/\p{Extended_Pictographic}|\p{Regional_Indicator}|\u200d|\ufe0f|\p{Cc}/gu, ' ').replace(/\s+/g, ' ').trim();
  const short = clean.length <= max ? clean : `${clean.slice(0, max).replace(/\s+\S*$/, '')}…`;
  return short.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
}

/** Di Mac, sharp mengabaikan `fontfile` dan memakai huruf bawaan. Huruf aslinya hanya terlihat di Linux, seperti di server. */
export async function draw(text: string, color: string, width: number, height: number, sizes: number[]) {
  for (const [i, size] of sizes.entries()) {
    const { data, info } = await sharp({ text: { text: `<span foreground="${color}">${text}</span>`, font: `Baloo 2 Kartu ${size}`, fontfile: asset('baloo-2-bold.ttf'), width, dpi: 72, rgba: true, wrap: 'word-char' } }).png().toBuffer({ resolveWithObject: true });
    if (info.height <= height && info.width <= width) return { data, height: info.height };
    // Ukuran terkecil pun tidak muat, jadi bagian bawahnya dipotong.
    if (i === sizes.length - 1) return { data: await sharp(data).extract({ left: 0, top: 0, width: Math.min(width, info.width), height: Math.min(height, info.height) }).png().toBuffer(), height: Math.min(height, info.height) };
  }
  throw new Error('Ukuran huruf belum diisi');
}

/** Fotonya ditampilkan utuh, seperti di halaman catatannya. */
export async function polaroid(file: string): Promise<OverlayOptions | null> {
  try {
    const { data, info } = await sharp(file).resize({ width: 420, height: 400, fit: 'inside' }).flatten({ background: '#fffaf0' })
      .extend({ top: 16, left: 16, right: 16, bottom: 44, background: '#fffaf0' }).png().toBuffer({ resolveWithObject: true });
    return { input: data, left: 906 - Math.round(info.width / 2), top: 325 - Math.round(info.height / 2) };
  } catch {
    return null;
  }
}

/** Semua lapisan ditaruh di atas latar kartu db-log, 1200x630. */
export const compose = (layers: OverlayOptions[]) =>
  sharp(asset('card-base.png')).composite(layers).jpeg({ quality: 86, chromaSubsampling: '4:4:4' }).timeout({ seconds: 20 }).toBuffer();

/** Kartu yang sudah jadi disimpan di memori. Yang paling lama dibuang duluan. */
export class CardStore {
  private readonly made = new Map<string, Buffer>();

  get(key: string) {
    return this.made.get(key);
  }

  set(key: string, image: Buffer) {
    if (this.made.size >= KEEP) this.made.delete(this.made.keys().next().value!);
    this.made.set(key, image);
  }
}
