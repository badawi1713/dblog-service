import { Inject, Injectable } from '@nestjs/common';
import sharp, { type OverlayOptions } from 'sharp';
import { CardStore, cardText, compose, draw, FULL_WIDTH, INK, LEFT, MUTED, polaroid, QUEUE, TOP } from '../media/card.js';
import { processImage } from '../media/image-work.js';
import { MediaService } from '../media/media.service.js';
import { PokedexService } from '../team/pokedex.service.js';
import { isPokemon } from '../team/regional.js';

export interface CardEntry { id: string; title: string; excerpt: string; body_md: string; entry_date: string; category: { name: string }; cover: { id: string } | null }

export function pokemonIn(body: string): number[] {
  const found = Array.from(body.matchAll(/\/api\/v1\/pokedex\/(\d{1,5})\/sprite/g), ([, number]) => Number(number));
  return [...new Set(found)].filter(isPokemon).slice(0, 6);
}

const photoIn = (body: string) => /\/api\/v1\/media\/([0-9a-f-]{36})/.exec(body)?.[1];

/** Gambar pratinjau saat link catatan dibagikan ke WhatsApp dan sejenisnya. */
@Injectable()
export class CardService {
  private readonly made = new CardStore();

  constructor(
    @Inject(MediaService) private readonly media: MediaService,
    @Inject(PokedexService) private readonly pokedex: PokedexService,
  ) {}

  async card(entry: CardEntry): Promise<Buffer> {
    const photo = entry.cover?.id ?? photoIn(entry.body_md);
    const team = photo ? [] : pokemonIn(entry.body_md);
    const key = JSON.stringify([entry.id, entry.title, entry.excerpt, entry.entry_date, entry.category.name, photo, team]);
    const ready = this.made.get(key);
    if (ready) return ready;
    const file = photo ? await this.media.find(photo).then(({ path }) => path, () => null) : null;
    const sprites = (await Promise.all(team.map((number) => this.pokedex.find(number).then(({ sprite }) => sprite, () => null)))).filter((sprite) => sprite !== null);
    const { image, pictures } = await processImage(QUEUE, async () => this.draw(entry, file, sprites));
    // Kartu yang gambarnya gagal dimuat tidak disimpan, supaya lengkap di permintaan berikutnya.
    if (pictures === (photo ? 1 : team.length)) this.made.set(key, image);
    return image;
  }

  private async draw(entry: CardEntry, file: string | null, sprites: string[]) {
    const layers: OverlayOptions[] = [];
    const photo = file ? await polaroid(file) : null;
    if (photo) layers.push(photo);
    const team = (await Promise.all(sprites.map((sprite, i) => this.standing(sprite, i, sprites.length)))).filter((layer) => layer !== null);
    layers.push(...team);

    const width = photo ? 560 : FULL_WIDTH;
    const date = new Intl.DateTimeFormat('id-ID', { dateStyle: 'long', timeZone: 'UTC' }).format(new Date(`${entry.entry_date}T00:00:00Z`));
    const label = await draw(`${cardText(entry.category.name, 40)} · ${date}`, MUTED, width, 44, [30, 24]);
    layers.push({ input: label.data, left: LEFT, top: TOP });
    const titleTop = TOP + 56;
    const title = await draw(cardText(entry.title, 120) || 'Log', INK, width, team.length > 0 ? 140 : 220, [92, 76, 62, 50, 42]);
    layers.push({ input: title.data, left: LEFT, top: titleTop });
    const excerpt = cardText(entry.excerpt, photo ? 90 : 130);
    if (excerpt && team.length === 0) {
      const { data } = await draw(excerpt, MUTED, width, 84, [32, 28]);
      layers.push({ input: data, left: LEFT, top: titleTop + title.height + 24 });
    }
    const image = await compose(layers);
    return { image, pictures: (photo ? 1 : 0) + team.length };
  }

  /** Pinggir sprite yang kosong dibuang, lalu semuanya berdiri di garis yang sama. */
  private async standing(sprite: string, index: number, total: number): Promise<OverlayOptions | null> {
    try {
      const { data, info } = await sharp(Buffer.from(sprite.slice(sprite.indexOf(',') + 1), 'base64')).trim().toBuffer({ resolveWithObject: true });
      const scale = Math.min(2, 172 / info.width);
      const [width, height] = [Math.round(info.width * scale), Math.round(info.height * scale)];
      const middle = 600 + (index - (total - 1) / 2) * 176;
      return { input: await sharp(data).resize({ width, height, kernel: 'nearest' }).png().toBuffer(), left: Math.round(middle - width / 2), top: 556 - height };
    } catch {
      return null;
    }
  }
}
