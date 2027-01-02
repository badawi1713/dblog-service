import { Inject, Injectable } from '@nestjs/common';
import type { OverlayOptions } from 'sharp';
import { CardStore, cardText, compose, draw, FULL_WIDTH, INK, LEFT, MUTED, polaroid, QUEUE, TOP } from '../media/card.js';
import { processImage } from '../media/image-work.js';
import { MediaService } from '../media/media.service.js';

export interface CardGoal { id: string; name: string; price: number; saved: number; target_at: Date; bought: boolean; cover: { id: string } | null }

const BAR = 28;
const TRACK = [229, 215, 174];
const DONE = [31, 107, 69];
const day = new Intl.DateTimeFormat('id-ID', { dateStyle: 'long', timeZone: 'Asia/Jakarta' });
/** "2027-01-02" menurut jam Jakarta. */
const jakartaDate = (at: Date) => at.toLocaleDateString('sv-SE', { timeZone: 'Asia/Jakarta' });
const rupiah = (value: number) => `Rp${value.toLocaleString('id-ID')}`;

/** Gambar pratinjau saat link target beli dibagikan. */
@Injectable()
export class GoalCardService {
  private readonly made = new CardStore();

  constructor(@Inject(MediaService) private readonly media: MediaService) {}

  async card(goal: CardGoal): Promise<Buffer> {
    const today = jakartaDate(new Date());
    const key = JSON.stringify([goal.id, goal.name, goal.price, goal.saved, goal.target_at, goal.bought, goal.cover?.id, today]);
    const ready = this.made.get(key);
    if (ready) return ready;
    const file = goal.cover ? await this.media.find(goal.cover.id).then(({ path }) => path, () => null) : null;
    const { image, complete } = await processImage(QUEUE, async () => this.draw(goal, file, today));
    // Kartu yang fotonya gagal dimuat tidak disimpan, supaya lengkap di permintaan berikutnya.
    if (complete) this.made.set(key, image);
    return image;
  }

  private async draw(goal: CardGoal, file: string | null, today: string) {
    const photo = file ? await polaroid(file) : null;
    const width = photo ? 560 : FULL_WIDTH;
    const layers: OverlayOptions[] = photo ? [photo] : [];
    const put = (input: Buffer, top: number) => layers.push({ input, left: LEFT, top });
    const label = await draw(`Target beli · ${goal.bought ? 'sudah terbeli' : day.format(goal.target_at)}`, MUTED, width, 44, [30, 24]);
    put(label.data, TOP);
    const title = await draw(cardText(goal.name, 80) || 'Target beli', INK, width, 150, [76, 62, 50, 42]);
    put(title.data, TOP + 56);
    const barTop = TOP + 56 + title.height + 24;
    const percent = Math.min(100, Math.floor((goal.saved / goal.price) * 100));
    layers.push({ ...bar(width, percent), left: LEFT, top: barTop });
    const amount = await draw(`${rupiah(goal.saved)} dari ${rupiah(goal.price)}, ${percent}%`, INK, width, 44, [34, 28, 24, 20]);
    put(amount.data, barTop + BAR + 14);
    const tip = savingLine(goal, today);
    if (tip) put((await draw(tip, MUTED, width, 40, [30, 26, 22, 18])).data, barTop + BAR + 14 + amount.height + 8);
    return { image: await compose(layers), complete: !goal.cover || photo !== null };
  }
}

/** Pembaca SVG dimatikan demi keamanan, jadi batangnya digambar langsung per piksel. */
function bar(width: number, percent: number): OverlayOptions {
  const radius = BAR / 2;
  const filled = percent === 0 ? 0 : Math.max(BAR, Math.round((width * percent) / 100));
  // Seberapa banyak piksel ini tertutup batang berujung bulat sepanjang `length`, dari 0 sampai 1.
  const cover = (x: number, y: number, length: number) => {
    const middle = Math.min(Math.max(x + 0.5, radius), length - radius);
    return Math.min(1, Math.max(0, radius + 0.5 - Math.hypot(x + 0.5 - middle, y + 0.5 - radius)));
  };
  const pixels = Buffer.alloc(width * BAR * 4);
  for (let y = 0; y < BAR; y++) for (let x = 0; x < width; x++) {
    const done = filled === 0 ? 0 : cover(x, y, filled);
    const rgb = TRACK.map((value, i) => Math.round(value + (DONE[i]! - value) * done));
    pixels.set([...rgb, Math.round(cover(x, y, width) * 255)], (y * width + x) * 4);
  }
  return { input: pixels, raw: { width, height: BAR, channels: 4 } };
}

/** Sama dengan `savingTip` di website: dibulatkan ke atas ke ribuan, dan bulan dilewati kalau sisa waktunya kurang dari 30 hari. */
export function savingLine({ price, saved, target_at, bought }: Pick<CardGoal, 'price' | 'saved' | 'target_at' | 'bought'>, today: string): string {
  const short = price - saved;
  if (bought || short <= 0) return '';
  const days = Math.round((Date.parse(jakartaDate(target_at)) - Date.parse(today)) / 86_400_000);
  const parts = [{ unit: 'hari', length: 1 }, { unit: 'bulan', length: 30 }].filter(({ length }) => length <= days)
    .map(({ unit, length }) => `${rupiah(Math.min(short, Math.ceil((short * length) / days / 1000) * 1000))}/${unit}`);
  return parts.length ? `Nabung ${parts.join(' atau ')}` : '';
}
