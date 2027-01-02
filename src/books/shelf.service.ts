import { Inject, Injectable, NotFoundException } from '@nestjs/common';
import { and, asc, eq, isNull, sql } from 'drizzle-orm';
import type { OverlayOptions } from 'sharp';
import { DB, type Database } from '../database/database.module.js';
import { books, entries } from '../database/schema.js';
import { CardStore, cardText, compose, draw, FULL_WIDTH, INK, LEFT, MUTED, polaroid, QUEUE, TOP } from '../media/card.js';
import { coverJson } from '../media/cover-json.js';
import { processImage } from '../media/image-work.js';
import { MediaService } from '../media/media.service.js';

interface Cover { id: string; alt: string; width: number; height: number }
export interface YearOfBook { id: string; title: string; author: string; pages: number; cover: Cover | null; in_year: number; read: number; minutes: number; last_read_on: string; slug: string }
export interface ShelfBook { id: string; title: string; author: string; pages: number; cover: Cover | null; /** Halaman yang dibaca di tahun itu. */ read_in_year: number; /** Total sampai akhir tahun itu. */ read: number; minutes: number; finished: boolean; slug: string }
export interface ShelfYear { year: number; pages: number; minutes: number; finished: number; books: ShelfBook[] }

/** Barisnya satu buku per tahun, urut tahun. Buku selesai hanya dihitung di tahun halamannya genap. */
export function shelvesOf(rows: YearOfBook[]): ShelfYear[] {
  const total = new Map<string, number>();
  const years = new Map<number, (ShelfBook & { last: string })[]>();
  for (const { in_year, read, last_read_on, ...book } of rows) {
    const before = total.get(book.id) ?? 0;
    const after = before + read;
    total.set(book.id, after);
    const shelf = years.get(in_year) ?? [];
    shelf.push({ ...book, read_in_year: read, read: after, finished: before < book.pages && after >= book.pages, last: last_read_on });
    years.set(in_year, shelf);
  }
  const sum = (shelf: ShelfBook[], of: (book: ShelfBook) => number) => shelf.reduce((all, book) => all + of(book), 0);
  return [...years].sort(([a], [b]) => b - a).map(([year, shelf]) => ({
    year,
    pages: sum(shelf, (book) => book.read_in_year),
    minutes: sum(shelf, (book) => book.minutes),
    finished: shelf.filter((book) => book.finished).length,
    books: shelf.sort((a, b) => b.last.localeCompare(a.last) || a.title.localeCompare(b.title)).map(({ last: _, ...book }) => book),
  }));
}

const count = (value: number) => value.toLocaleString('id-ID');
export function durationText(minutes: number): string {
  const [hours, rest] = [Math.floor(minutes / 60), minutes % 60];
  return [hours && `${count(hours)} jam`, rest && `${rest} menit`].filter(Boolean).join(' ');
}

@Injectable()
export class ShelfService {
  private readonly made = new CardStore();

  constructor(@Inject(DB) private readonly db: Database, @Inject(MediaService) private readonly media: MediaService) {}

  /** Hanya dari catatan publik, jadi bacaan yang privat tidak terlihat dari angkanya. */
  async years(): Promise<ShelfYear[]> {
    const year = sql<number>`extract(year from ${entries.entryDate})::int`;
    const rows = await this.db.select({
      id: books.id, title: books.title, author: books.author, pages: books.pages, cover: coverJson('"books"."cover_id"'),
      in_year: year,
      read: sql<number>`sum(${entries.pagesRead})::int`,
      minutes: sql<number>`coalesce(sum(${entries.minutesRead}), 0)::int`,
      last_read_on: sql<string>`max(${entries.entryDate})::text`,
      slug: sql<string>`(array_agg(${entries.slug} order by ${entries.entryDate} desc, ${entries.createdAt} desc))[1]`,
    }).from(entries).innerJoin(books, and(eq(books.id, entries.bookId), isNull(books.deletedAt)))
      .where(and(isNull(entries.deletedAt), eq(entries.status, 'publik')))
      .groupBy(books.id, year).orderBy(asc(year), asc(books.id));
    return shelvesOf(rows as YearOfBook[]);
  }

  async card(year: number): Promise<Buffer> {
    const shelf = (await this.years()).find((one) => one.year === year);
    if (!shelf) throw new NotFoundException();
    const cover = shelf.books.find((book) => book.cover)?.cover?.id;
    const titles = shelf.books.slice(0, 3).map(({ title }) => title).join(', ');
    const key = JSON.stringify([year, shelf.books.length, shelf.pages, shelf.minutes, shelf.finished, titles, cover]);
    const ready = this.made.get(key);
    if (ready) return ready;
    const file = cover ? await this.media.find(cover).then(({ path }) => path, () => null) : null;
    const { image, complete } = await processImage(QUEUE, async () => {
      const photo = file ? await polaroid(file) : null;
      const width = photo ? 560 : FULL_WIDTH;
      const layers: OverlayOptions[] = photo ? [photo] : [];
      let top = TOP;
      const line = async (text: string, color: string, height: number, sizes: number[], gap: number) => {
        const { data, height: used } = await draw(text, color, width, height, sizes);
        layers.push({ input: data, left: LEFT, top });
        top += used + gap;
      };
      await line(`Rak buku · ${year}`, MUTED, 44, [30], 20);
      await line(`${count(shelf.books.length)} buku, ${count(shelf.pages)} halaman`, INK, 170, [80, 68, 56, 46], 18);
      if (shelf.minutes > 0) await line(`${durationText(shelf.minutes)} membaca`, INK, 48, [38, 32, 26], 12);
      await line(cardText(titles, 90), MUTED, 76, [28, 25], 0);
      return { image: await compose(layers), complete: !cover || photo !== null };
    });
    if (complete) this.made.set(key, image);
    return image;
  }
}
