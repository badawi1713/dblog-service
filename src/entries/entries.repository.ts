import { Inject, Injectable } from '@nestjs/common';
import { and, count, desc, eq, isNotNull, isNull, or, type SQL, sql } from 'drizzle-orm';
import type { Executor } from '../audit/audit.service.js';
import { coverJson } from '../media/cover-json.js';
import { whoOf } from '../audit/who.js';
import { DB, type Database } from '../database/database.module.js';
import { books, categories, courses, entries, entryTags, media, type Status, tags, withoutAccents } from '../database/schema.js';
import { DetailedException } from '../common/error.filter.js';
import { PREVIEW_SOURCE, previewOf } from './preview.js';
import { toSlug } from './slug.js';

export interface ListFilter {
  page: number;
  per_page: number;
  status?: Status | undefined;
  category?: string | undefined;
  tag?: string | undefined;
  month?: string | undefined;
  search?: string | undefined;
  gallery?: 'true' | undefined;
}

/*
 * Tag diambil lewat subquery json_agg, bukan JOIN biasa. JOIN akan menggandakan baris catatan
 * sebanyak tag-nya, sehingga LIMIT menghitung baris yang salah.
 */
const tagList = sql<{ name: string; slug: string }[]>`(
  select coalesce(json_agg(json_build_object('name', t.name, 'slug', t.slug) order by t.name), '[]'::json)
  from entry_tag et join tags t on t.id = et.tag_id
  where et.entry_id = ${sql.raw('"entries"."id"')}
)`;

/*
 * Nomor yang tampil: urutan catatan publik dari tanggal terlama. Dihitung saat dibaca, jadi tetap urut
 * walau ada catatan baru untuk tanggal lama. Kolom entries.number hanya menentukan urutan di tanggal yang sama.
 * Catatan privat dan draft bernilai null, supaya nomor publik tidak bolong.
 */
const publicNumber = sql<number | null>`case when ${sql.raw('"entries"."status"')} = 'publik' and ${sql.raw('"entries"."deleted_at"')} is null then (
  select count(*)::int from entries e
  where e.status = 'publik' and e.deleted_at is null
    and (e.entry_date, e.number) <= (${sql.raw('"entries"."entry_date"')}, ${sql.raw('"entries"."number"')})
) end`;

/*
 * Jumlah dari catatan pertama buku atau mata kuliahnya sampai catatan ini, memakai urutan (tanggal, nomor) yang sama dengan daftar Log.
 * Catatan privat ikut dihitung, supaya progresnya benar. Yang terlihat publik hanya jumlahnya.
 */
const soFar = (owner: 'book_id' | 'course_id', column: 'pages_read' | 'minutes_read' | 'lessons_passed' | 'minutes_studied') => sql<number>`(
  select coalesce(sum(e.${sql.raw(column)}), 0)::int from entries e
  where e.${sql.raw(owner)} = ${sql.raw(`"entries"."${owner}"`)} and e.deleted_at is null
    and (e.entry_date, e.number) <= (${sql.raw('"entries"."entry_date"')}, ${sql.raw('"entries"."number"')})
)`;

const summary = {
  id: entries.id,
  number: publicNumber.as('public_number'),
  title: entries.title,
  slug: entries.slug,
  excerpt: entries.excerpt,
  category: { slug: categories.slug, name: categories.name, icon: categories.icon, color: categories.color },
  status: entries.status,
  entry_date: entries.entryDate,
  calories: entries.calories,
  entry_time: sql<string | null>`to_char(${entries.entryTime}, 'HH24:MI')`,
  published_at: entries.publishedAt,
  created_at: entries.createdAt,
  created_by: whoOf(entries.createdBy),
  updated_by: whoOf(entries.updatedBy),
  updated_at: entries.updatedAt,
  tags: tagList.as('tag_list'),
  pages_read: entries.pagesRead,
  minutes_read: entries.minutesRead,
  lessons_passed: entries.lessonsPassed,
  minutes_studied: entries.minutesStudied,
  cover: { id: media.id, width: media.width, height: media.height, alt: media.alt },
};
const bodyStart = sql<string>`left(${entries.bodyMd}, ${PREVIEW_SOURCE})`;
const withPreview = <T extends { excerpt: string; body_start: string }>({ body_start, ...row }: T) => ({ ...row, preview: previewOf(row.excerpt, body_start) });
const detail = { ...summary, body_md: entries.bodyMd, book: { id: books.id, title: books.title, author: books.author, pages: books.pages, year: books.year, synopsis: books.synopsis, cover: coverJson('"books"."cover_id"'), read: soFar('book_id', 'pages_read'), minutes: soFar('book_id', 'minutes_read') }, course: { id: courses.id, name: courses.name, lessons: courses.lessons, passed: soFar('course_id', 'lessons_passed'), minutes: soFar('course_id', 'minutes_studied') } };

const liveCover = and(eq(media.id, entries.coverId), isNull(media.deletedAt));
const ownBook = eq(books.id, entries.bookId);
const ownCourse = eq(courses.id, entries.courseId);
const ownCategory = eq(categories.id, entries.categoryId);
const notDeleted = isNull(entries.deletedAt);
/** Satu-satunya definisi "boleh dilihat publik". Semua jalur publik memakai syarat ini. */
export const isPublic = and(eq(entries.status, 'publik'), notDeleted)!;

/** "C" dan "C++" menghasilkan slug yang sama. Digabung diam-diam, nama tag catatan privat bisa tampil di publik. */
function assertSameTag(existing: string, name: string) {
  if (existing.toLowerCase() !== name.toLowerCase()) {
    throw new DetailedException(422, { tags: [`Tag "${name}" terlalu mirip dengan "${existing}". Pakai nama lain.`] });
  }
}

@Injectable()
export class EntriesRepository {
  constructor(@Inject(DB) private readonly db: Database) {}

  async list(filter: ListFilter) {
    const query = filter.search ? sql`websearch_to_tsquery('indonesian', ${withoutAccents(sql`${filter.search}::text`)})` : null;
    const where = and(
      filter.status === 'publik' ? isPublic : notDeleted,
      filter.status ? eq(entries.status, filter.status) : undefined,
      filter.category ? eq(categories.slug, filter.category) : undefined,
      // EXISTS berhenti di tag pertama yang cocok dan tidak menggandakan baris.
      filter.tag ? sql`exists (select 1 from entry_tag et join tags t on t.id = et.tag_id where et.entry_id = ${entries.id} and t.slug = ${filter.tag})` : undefined,
      // Rentang tanggal bisa memakai indeks, sedangkan to_char(entry_date) = ... tidak bisa.
      filter.month ? sql`${entries.entryDate} >= ${`${filter.month}-01`}::date and ${entries.entryDate} < ${`${filter.month}-01`}::date + interval '1 month'` : undefined,
      filter.gallery ? and(isNotNull(entries.coverId), eq(categories.showInGallery, true)) : undefined,
      query ? sql`${entries.search} @@ ${query}` : undefined,
    );
    const order: SQL[] = [desc(entries.entryDate), desc(entries.number)];
    if (query) order.unshift(sql`ts_rank(${entries.search}, ${query}) desc`);

    const [rows, [total]] = await Promise.all([
      this.db.select({ ...summary, body_start: bodyStart }).from(entries).innerJoin(categories, ownCategory).leftJoin(media, liveCover).where(where)
        .orderBy(...order).limit(filter.per_page).offset((filter.page - 1) * filter.per_page),
      this.db.select({ value: count() }).from(entries).innerJoin(categories, ownCategory).where(where),
    ]);
    return { rows: rows.map(withPreview), total: total!.value };
  }

  async findPublicBySlug(slug: string) {
    const [row] = await this.db.select(detail).from(entries).innerJoin(categories, ownCategory).leftJoin(media, liveCover).leftJoin(books, ownBook).leftJoin(courses, ownCourse)
      .where(and(isPublic, eq(entries.slug, slug)));
    return row ?? null;
  }

  /**
   * Catatan publik tepat sebelum dan sesudah catatan ini, di kategori yang sama. Tanpa batas kategori, hampir semua
   * tetangganya adalah catatan ngoding otomatis. Perbandingan pasangan (tanggal, nomor) memakai urutan
   * yang sama dengan daftar Log, dan LIMIT 1 cukup membaca satu baris dari indeksnya.
   */
  async neighbors(slug: string) {
    const beside = async (older: boolean) => {
      const { rows } = await this.db.execute<{ slug: string; title: string; entry_date: string }>(sql`
        select e.slug, e.title, to_char(e.entry_date, 'YYYY-MM-DD') as entry_date
        from entries e, entries own
        where own.slug = ${slug} and own.status = 'publik' and own.deleted_at is null
          and e.status = 'publik' and e.deleted_at is null and e.category_id = own.category_id
          and (e.entry_date, e.number) ${older ? sql`<` : sql`>`} (own.entry_date, own.number)
        order by e.entry_date ${older ? sql`desc` : sql`asc`}, e.number ${older ? sql`desc` : sql`asc`} limit 1`);
      return rows[0] ?? null;
    };
    const [older, newer] = await Promise.all([beside(true), beside(false)]);
    return { older, newer };
  }

  /** Catatan publik di tanggal dan bulan yang sama, dari tahun-tahun sebelum `date`. */
  async onThisDay(date: string) {
    const rows = await this.db.select({ ...summary, body_start: bodyStart }).from(entries).innerJoin(categories, ownCategory).leftJoin(media, liveCover)
      .where(and(isPublic, sql`to_char(${entries.entryDate}, 'MM-DD') = ${date.slice(5)}`, sql`${entries.entryDate} < ${date}::date`))
      .orderBy(desc(entries.entryDate), desc(entries.number)).limit(6);
    return rows.map(withPreview);
  }

  async findById(id: string, tx: Executor = this.db) {
    const [row] = await tx.select(detail).from(entries).innerJoin(categories, ownCategory).leftJoin(media, liveCover).leftJoin(books, ownBook).leftJoin(courses, ownCourse)
      .where(and(notDeleted, eq(entries.id, id)));
    return row ?? null;
  }

  /** GROUP BY menghitung catatan publik per tag. Tag yang hanya dipakai catatan privat tidak muncul. */
  publicTags() {
    return this.db.select({ name: tags.name, slug: tags.slug, count: count() })
      .from(tags)
      .innerJoin(entryTags, eq(entryTags.tagId, tags.id))
      .innerJoin(entries, and(eq(entries.id, entryTags.entryId), isPublic))
      .groupBy(tags.id)
      .orderBy(desc(count()), tags.name)
      .limit(100);
  }

  publicMonths() {
    const month = sql<string>`to_char(${entries.entryDate}, 'YYYY-MM')`;
    return this.db.select({ month, count: count() }).from(entries).where(isPublic)
      .groupBy(month).orderBy(desc(month)).limit(600);
  }

  async takenSlugs(base: string, exceptId: string | null, tx: Executor): Promise<Set<string>> {
    // Kunci ini membuat dua penyimpanan serentak bergantian memilih slug. Lepas sendiri di akhir transaksi.
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext('entries.slug'))`);
    const rows = await tx.select({ slug: entries.slug }).from(entries).where(and(
      notDeleted,
      or(eq(entries.slug, base), sql`${entries.slug} ~ ${`^${base}-[0-9]+$`}`),
      exceptId ? sql`${entries.id} <> ${exceptId}` : undefined,
    ));
    return new Set(rows.map((row) => row.slug));
  }

  async setTags(entryId: string, names: string[], tx: Executor) {
    await tx.delete(entryTags).where(eq(entryTags.entryId, entryId));
    const bySlug = new Map<string, string>();
    for (const name of names) {
      const slug = toSlug(name);
      assertSameTag(bySlug.get(slug) ?? name, name);
      bySlug.set(slug, name);
    }
    if (bySlug.size === 0) return;
    // DO UPDATE yang tidak mengubah apa pun diperlukan, karena DO NOTHING tidak mengembalikan id tag lama.
    const rows = await tx.insert(tags).values([...bySlug].map(([slug, name]) => ({ slug, name })))
      .onConflictDoUpdate({ target: tags.slug, set: { slug: sql`excluded.slug` } })
      .returning({ id: tags.id, slug: tags.slug, name: tags.name });
    for (const tag of rows) assertSameTag(tag.name, bySlug.get(tag.slug)!);
    await tx.insert(entryTags).values(rows.map((tag) => ({ entryId, tagId: tag.id })));
  }
}
