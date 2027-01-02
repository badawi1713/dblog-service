import { sql, type SQL, type SQLWrapper } from 'drizzle-orm';
import {
  bigint, boolean, check, customType, date, index, integer, jsonb, pgEnum, pgTable, primaryKey, smallint,
  text, time, timestamp, uniqueIndex, uuid,
} from 'drizzle-orm/pg-core';

export const STATUSES = ['draft', 'privat', 'publik'] as const;
export type Status = (typeof STATUSES)[number];

export const entryStatus = pgEnum('entry_status', STATUSES);

const tsvector = customType<{ data: string }>({ dataType: () => 'tsvector' });
/** Memecah "é" menjadi "e" dan tanda aksennya, lalu membuang tandanya. Dipakai di kolom dan kata pencarian, supaya "pokemon" menemukan "Pokémon". */
export const withoutAccents = (text: SQLWrapper): SQL => sql`regexp_replace(normalize(${text}, NFKD), '[\\u0300-\\u036f]', '', 'g')`;

// uuidv7() bawaan PostgreSQL 18: urut berdasarkan waktu, jadi indeksnya tetap rapat.
const id = () => uuid().primaryKey().default(sql`uuidv7()`);
const at = (name: string) => timestamp(name, { withTimezone: true });
const timestamps = {
  createdAt: at('created_at').notNull().defaultNow(),
  updatedAt: at('updated_at').notNull().defaultNow().$onUpdate(() => new Date()),
};

export const users = pgTable('users', {
  id: id(),
  email: text().notNull(),
  passwordHash: text('password_hash').notNull(),
  totpSecret: text('totp_secret').notNull(),
  // Langkah waktu TOTP terakhir yang dipakai, supaya satu kode tidak bisa dipakai dua kali.
  totpLastStep: integer('totp_last_step').notNull().default(0),
  ...timestamps,
  deletedAt: at('deleted_at'),
}, (t) => [uniqueIndex('users_email_unique').on(sql`lower(${t.email})`).where(sql`${t.deletedAt} is null`)]);

// Kunci berupa hash, jadi email dan IP yang dicoba tidak tersimpan. Lihat AuthService untuk isi kuncinya.
export const loginAttempts = pgTable('login_attempts', {
  key: text().primaryKey(),
  failed: integer().notNull(),
  lockedUntil: at('locked_until'),
  updatedAt: at('updated_at').notNull().defaultNow(),
});

const actors = {
  createdBy: uuid('created_by').references(() => users.id),
  updatedBy: uuid('updated_by').references(() => users.id),
  deletedAt: at('deleted_at'),
  deletedBy: uuid('deleted_by').references(() => users.id),
};

export const sessions = pgTable('sessions', {
  id: id(),
  userId: uuid('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  tokenHash: text('token_hash').notNull(),
  lastSeenAt: at('last_seen_at').notNull().defaultNow(),
  expiresAt: at('expires_at').notNull(),
  createdAt: at('created_at').notNull().defaultNow(),
}, (t) => [uniqueIndex('sessions_token_hash_unique').on(t.tokenHash), index('sessions_user_id_index').on(t.userId)]);

export const media = pgTable('media', {
  id: id(),
  path: text().notNull(),
  mime: text().notNull(),
  width: integer().notNull(),
  height: integer().notNull(),
  alt: text().notNull().default(''),
  /** GIF yang disimpan sebagai WebP bergerak. Website memakainya untuk menyediakan versi diamnya. */
  animated: boolean().notNull().default(false),
  ...timestamps,
  ...actors,
});

export const categories = pgTable('categories', {
  id: id(),
  // Dipakai di alamat arsip. Tidak ikut berubah saat namanya diganti, supaya tautan lama tetap hidup.
  slug: text().notNull(),
  name: text().notNull(),
  icon: text().notNull(),
  color: text().notNull(),
  position: integer().notNull().default(0),
  showInGallery: boolean('show_in_gallery').notNull().default(false),
  ...timestamps,
  ...actors,
}, (t) => [
  uniqueIndex('categories_slug_unique').on(t.slug).where(sql`${t.deletedAt} is null`),
  uniqueIndex('categories_name_unique').on(sql`lower(${t.name})`).where(sql`${t.deletedAt} is null`),
]);

/** Satu baris per buku. Progresnya dijumlah dari `pages_read` semua catatannya, jadi tidak disimpan di sini. */
export const books = pgTable('books', {
  id: id(),
  title: text().notNull(),
  author: text().notNull().default(''),
  pages: integer().notNull(),
  /** Tahun rilis, boleh kosong. */
  year: integer(),
  synopsis: text().notNull().default(''),
  coverId: uuid('cover_id').references(() => media.id, { onDelete: 'set null' }),
  ...timestamps,
  ...actors,
}, (t) => [
  index('books_cover_id_index').on(t.coverId),
  uniqueIndex('books_title_unique').on(sql`lower(${t.title})`).where(sql`${t.deletedAt} is null`),
  check('books_pages_check', sql`${t.pages} between 1 and 10000`),
  check('books_year_check', sql`${t.year} between 1000 and 2100`),
]);

/** Satu baris per mata kuliah. Progresnya dijumlah dari semua catatannya, jadi tidak disimpan di sini. */
export const courses = pgTable('courses', {
  id: id(),
  name: text().notNull(),
  /** Jumlah pertemuan. Kosong kalau tidak ada jumlah tetap, misalnya menggambar. */
  lessons: integer(),
  ...timestamps,
  ...actors,
}, (t) => [
  uniqueIndex('courses_name_unique').on(sql`lower(${t.name})`).where(sql`${t.deletedAt} is null`),
  check('courses_lessons_check', sql`${t.lessons} between 1 and 1000`),
]);

export const entries = pgTable('entries', {
  id: id(),
  // Urutan dibuat, dipakai untuk mengurutkan catatan di tanggal yang sama. Nomor "No. 024" yang tampil dihitung dari tanggal, lihat entries.repository.ts.
  number: integer().notNull().generatedAlwaysAsIdentity(),
  title: text().notNull(),
  slug: text().notNull(),
  excerpt: text().notNull().default(''),
  bodyMd: text('body_md').notNull().default(''),
  categoryId: uuid('category_id').notNull().references(() => categories.id),
  status: entryStatus().notNull().default('privat'),
  entryDate: date('entry_date', { mode: 'string' }).notNull(),
  // Jam setempat, boleh kosong karena tidak semua catatan punya jam.
  entryTime: time('entry_time', { precision: 0 }),
  // Perkiraan kalori yang terbakar, dalam kkal.
  calories: integer(),
  bookId: uuid('book_id').references(() => books.id),
  /** Halaman yang dibaca di catatan ini saja, bukan nomor halaman terakhir. */
  pagesRead: integer('pages_read'),
  /** Lama membaca di catatan ini, dalam menit. Boleh kosong. */
  minutesRead: integer('minutes_read'),
  courseId: uuid('course_id').references(() => courses.id),
  /** Pertemuan yang lulus di catatan ini saja, bukan nomor pertemuannya. Boleh kosong. */
  lessonsPassed: integer('lessons_passed'),
  /** Lama belajar di catatan ini, dalam menit. Boleh kosong. */
  minutesStudied: integer('minutes_studied'),
  publishedAt: at('published_at'),
  coverId: uuid('cover_id').references(() => media.id, { onDelete: 'set null' }),
  // Kolom turunan: PostgreSQL memperbaruinya sendiri. Judul diberi bobot lebih tinggi dari isi.
  search: tsvector().generatedAlwaysAs((): SQL => sql`setweight(to_tsvector('indonesian', ${withoutAccents(entries.title)}), 'A') || setweight(to_tsvector('indonesian', ${withoutAccents(sql`${entries.excerpt} || ' ' || ${entries.bodyMd}`)}), 'B')`),
  ...timestamps,
  ...actors,
}, (t) => [
  uniqueIndex('entries_number_unique').on(t.number),
  // Unik hanya untuk catatan yang belum dihapus, jadi slug bisa dipakai lagi.
  uniqueIndex('entries_slug_unique').on(t.slug).where(sql`${t.deletedAt} is null`),
  // Indeks parsial untuk daftar publik, urutannya sama dengan query beranda.
  index('entries_public_list_index').on(t.entryDate.desc().nullsFirst(), t.number.desc().nullsFirst())
    .where(sql`${t.status} = 'publik' and ${t.deletedAt} is null`),
  index('entries_cover_id_index').on(t.coverId),
  index('entries_category_id_index').on(t.categoryId),
  index('entries_book_id_index').on(t.bookId),
  check('entries_book_pages_check', sql`(${t.bookId} is null) = (${t.pagesRead} is null) and ${t.pagesRead} > 0`),
  check('entries_minutes_read_check', sql`${t.minutesRead} is null or (${t.bookId} is not null and ${t.minutesRead} between 1 and 1440)`),
  index('entries_course_id_index').on(t.courseId),
  check('entries_lessons_passed_check', sql`${t.lessonsPassed} is null or (${t.courseId} is not null and ${t.lessonsPassed} between 1 and 1000)`),
  check('entries_minutes_studied_check', sql`${t.minutesStudied} is null or (${t.courseId} is not null and ${t.minutesStudied} between 1 and 1440)`),
  index('entries_search_index').using('gin', t.search),
]);

export const tags = pgTable('tags', {
  id: id(),
  name: text().notNull(),
  slug: text().notNull(),
  ...timestamps,
}, (t) => [uniqueIndex('tags_slug_unique').on(t.slug)]);

export const entryTags = pgTable('entry_tag', {
  entryId: uuid('entry_id').notNull().references(() => entries.id, { onDelete: 'cascade' }),
  tagId: uuid('tag_id').notNull().references(() => tags.id, { onDelete: 'cascade' }),
}, (t) => [primaryKey({ columns: [t.entryId, t.tagId] }), index('entry_tag_tag_id_index').on(t.tagId)]);

export interface ProfileLink { label: string; url: string }

/** Yang tampil di paspor dari tanggal lahirnya. Lambang zodiaknya selalu ada. */
export const PASSPORT_SHOWS = ['umur', 'bulan', 'zodiak'] as const;

export const profile = pgTable('profile', {
  id: id(),
  name: text().notNull(),
  headline: text().notNull().default(''),
  intro: text().notNull().default(''),
  aboutMd: text('about_md').notNull().default(''),
  skills: text().array().notNull().default(sql`'{}'::text[]`),
  links: jsonb().$type<ProfileLink[]>().notNull().default([]),
  photoId: uuid('photo_id').references(() => media.id, { onDelete: 'set null' }),
  /** Kalimat pendek di balon paspor. */
  greeting: text().notNull().default(''),
  /** Makanan atau minuman kesukaan, boleh diawali emoji. */
  favorite: text().notNull().default(''),
  /** Hanya untuk menghitung umur. Tidak pernah dikirim ke pengunjung. */
  birthDate: date('birth_date', { mode: 'string' }),
  /** Label yang ditempel di foto paspor. Kosong berarti tanpa label. */
  passportBadge: text('passport_badge').notNull().default('Warga db-log'),
  passportShows: text('passport_shows', { enum: PASSPORT_SHOWS }).notNull().default('umur'),
  updatedBy: uuid('updated_by').references(() => users.id),
  ...timestamps,
  // Indeks unik atas nilai tetap: baris kedua selalu bentrok, jadi tabel ini paling banyak berisi satu baris.
}, (t) => [
  uniqueIndex('profile_single_row').on(sql`(true)`),
  check('profile_passport_shows_check', sql`${t.passportShows} in ('umur', 'bulan', 'zodiak')`),
]);

export const projects = pgTable('projects', {
  id: id(),
  title: text().notNull(),
  slug: text().notNull(),
  summary: text().notNull().default(''),
  role: text().notNull().default(''),
  year: integer().notNull(),
  stack: text().array().notNull().default(sql`'{}'::text[]`),
  url: text().notNull().default(''),
  repoUrl: text('repo_url').notNull().default(''),
  bodyMd: text('body_md').notNull().default(''),
  status: entryStatus().notNull().default('privat'),
  position: integer().notNull().default(0),
  publishedAt: at('published_at'),
  coverId: uuid('cover_id').references(() => media.id, { onDelete: 'set null' }),
  ...timestamps,
  ...actors,
}, (t) => [
  uniqueIndex('projects_slug_unique').on(t.slug).where(sql`${t.deletedAt} is null`),
  index('projects_cover_id_index').on(t.coverId),
]);

export const experiences = pgTable('experiences', {
  id: id(),
  company: text().notNull(),
  role: text().notNull(),
  // Selalu tanggal 1. Yang dipakai hanya bulan dan tahunnya.
  startedOn: date('started_on', { mode: 'string' }).notNull(),
  endedOn: date('ended_on', { mode: 'string' }),
  summary: text().notNull().default(''),
  ...timestamps,
  ...actors,
}, (t) => [check('experiences_period_check', sql`${t.endedOn} is null or ${t.endedOn} >= ${t.startedOn}`)]);

export const POKEMON_GENDERS = ['male', 'female', 'none'] as const;
/** Pokémon yang pernah dipilih, disalin sekali dari PokeAPI. Dipakai tim, catatan Mading, dan isi Log, jadi gambarnya tetap ada walau PokeAPI mati. */
export const pokemon = pgTable('pokemon', {
  /** Nomor di PokeAPI, ditambah 20000 untuk versi shiny. Lihat team/regional.ts. */
  number: smallint().primaryKey(),
  name: text().notNull(),
  types: text().array().notNull(),
  /** HP, Attack, Defense, Sp. Atk, Sp. Def, Speed. */
  stats: smallint().array().notNull(),
  /** Gender yang mungkin untuk spesies ini. */
  genders: text({ enum: POKEMON_GENDERS }).array().notNull(),
  /** Data URI. */
  sprite: text().notNull(),
  /** Hanya ada kalau betinanya berbeda rupa. */
  spriteFemale: text('sprite_female'),
  createdAt: at('created_at').notNull().defaultNow(),
}, (t) => [check('pokemon_stats_check', sql`cardinality(${t.stats}) = 6`), check('pokemon_number_check', sql`${t.number} between 1 and 32000`)]);

export const TEAM_SIZE = 6;
/** Tim Pokémon pemilik di halaman Profil. Datanya disalin dari PokeAPI saat dipilih, termasuk sprite-nya sebagai data URI. */
export const teamMembers = pgTable('team_members', {
  id: id(),
  /** Urutan 1 sampai 6. Nilai negatif hanya ada di tengah transaksi yang menukar dua tempat. */
  position: smallint().notNull(),
  /** Sama seperti nomor di tabel pokemon. */
  number: smallint().notNull(),
  name: text().notNull(),
  types: text().array().notNull(),
  /** HP, Attack, Defense, Sp. Atk, Sp. Def, Speed. */
  stats: smallint().array().notNull(),
  sprite: text().notNull(),
  nickname: text().notNull().default(''),
  level: smallint(),
  /** Kosong untuk anggota yang disimpan sebelum gender dicatat. */
  gender: text({ enum: POKEMON_GENDERS }),
  reason: text().notNull().default(''),
  ...timestamps,
  ...actors,
}, (t) => [
  uniqueIndex('team_members_position_unique').on(t.position).where(sql`${t.deletedAt} is null`),
  check('team_members_position_check', sql`abs(${t.position}) between 1 and 6`),
  check('team_members_gender_check', sql`${t.gender} in ('male', 'female', 'none')`),
  check('team_members_level_check', sql`${t.level} between 1 and 100`),
  check('team_members_stats_check', sql`cardinality(${t.stats}) = 6`),
]);

/** Bahan grafik jam ngoding dan layar, diisi oleh `coding:import`. */
export const dailyHours = pgTable('daily_hours', {
  date: date({ mode: 'string' }).primaryKey(),
  /** Menit di tiap jam, 24 angka dari jam 00. */
  coding: smallint().array().notNull(),
  /** Kosong kalau tidak tercatat, misalnya hari yang sudah hilang dari log Mac. */
  screen: smallint().array(),
  updatedAt: at('updated_at').notNull().defaultNow(),
}, (t) => [check('daily_hours_length_check', sql`cardinality(${t.coding}) = 24 and cardinality(${t.screen}) = 24`)]);

export const EVENT_KINDS = ['libur', 'cuti', 'acara'] as const;
export const eventKind = pgEnum('event_kind', EVENT_KINDS);

/** Isi kalender Mading. Hari libur resmi dimasukkan lewat migrasi, lalu boleh diubah admin seperti acara lain. */
export const events = pgTable('events', {
  id: id(),
  title: text().notNull(),
  kind: eventKind().notNull(),
  startsOn: date('starts_on', { mode: 'string' }).notNull(),
  // Sama dengan starts_on kalau hanya sehari.
  endsOn: date('ends_on', { mode: 'string' }).notNull(),
  startTime: time('start_time'),
  note: text().notNull().default(''),
  ...timestamps,
  ...actors,
}, (t) => [
  check('events_period_check', sql`${t.endsOn} >= ${t.startsOn}`),
  index('events_period_index').on(t.startsOn, t.endsOn).where(sql`${t.deletedAt} is null`),
]);

/** Batas harga dan tabungan, dalam rupiah. Jauh di bawah batas angka bulat JavaScript. */
export const MAX_RUPIAH = 1_000_000_000_000;

/** Barang yang ingin dibeli, tampil sebagai widget di Mading. */
export const goals = pgTable('goals', {
  id: id(),
  name: text().notNull(),
  note: text().notNull().default(''),
  /** Halaman tempat membelinya. Kosong kalau belum ada. */
  url: text().notNull().default(''),
  /** Rupiah bulat. */
  price: bigint({ mode: 'number' }).notNull(),
  /** Saldo awal, sebelum tabungan dicatat satu per satu. Totalnya adalah ini ditambah semua baris goal_savings. */
  saved: bigint({ mode: 'number' }).notNull().default(0),
  targetAt: at('target_at').notNull(),
  coverId: uuid('cover_id').references(() => media.id, { onDelete: 'set null' }),
  // Bawaannya tertutup, karena isinya data keuangan.
  isPublic: boolean('is_public').notNull().default(false),
  bought: boolean().notNull().default(false),
  ...timestamps,
  ...actors,
}, (t) => [
  index('goals_cover_id_index').on(t.coverId),
  check('goals_price_check', sql`${t.price} between 1 and 1000000000000`),
  check('goals_saved_check', sql`${t.saved} between 0 and 1000000000000`),
]);

/** Satu baris per kali menabung. */
export const goalSavings = pgTable('goal_savings', {
  id: id(),
  goalId: uuid('goal_id').notNull().references(() => goals.id, { onDelete: 'cascade' }),
  amount: bigint({ mode: 'number' }).notNull(),
  savedOn: date('saved_on', { mode: 'string' }).notNull(),
  ...timestamps,
  ...actors,
}, (t) => [
  index('goal_savings_goal_id_index').on(t.goalId).where(sql`${t.deletedAt} is null`),
  check('goal_savings_amount_check', sql`${t.amount} between 1 and 1000000000000`),
]);

export const NOTE_STATUSES = ['menunggu', 'tampil', 'ditolak'] as const;
export const NOTE_COLORS = ['kuning', 'merah-muda', 'biru', 'hijau', 'ungu', 'persik', 'putih', 'abu-abu'] as const;
export const noteStatus = pgEnum('note_status', NOTE_STATUSES);

/** Catatan tempel dari pengunjung. Baru tampil setelah disetujui admin. */
/** Format di satu potongan tulisan: huruf awal, huruf akhir, lalu tebal, miring, atau coret. */
export type TextStyle = [start: number, end: number, mark: 'b' | 'i' | 's'];

export const boardNotes = pgTable('board_notes', {
  id: id(),
  name: text().notNull().default(''),
  /** Selalu teks polos. Formatnya terpisah di styles, jadi tidak ada HTML atau Markdown yang perlu disaring. */
  body: text().notNull(),
  styles: jsonb().$type<TextStyle[]>().notNull().default([]),
  color: text().notNull(),
  status: noteStatus().notNull().default('menunggu'),
  imageId: uuid('image_id').references(() => media.id),
  /** Stiker Pokémon, boleh kosong. */
  pokemon: smallint().references(() => pokemon.number),
  /** Balasan admin, teks atau emoji sampai 15 karakter. */
  reply: text().notNull().default(''),
  /** Pokémon di balasan admin, boleh tanpa teks. */
  replyPokemon: smallint('reply_pokemon').references(() => pokemon.number),
  /** Hash kunci di cookie penulisnya. Kosong kalau ditulis admin. */
  ownerHash: text('owner_hash'),
  /** Hanya untuk admin. Dikosongkan setelah 90 hari, lihat BoardService. */
  ip: text(),
  network: text(),
  postedOn: date('posted_on', { mode: 'string' }).notNull().default(sql`(now() at time zone 'Asia/Jakarta')::date`),
  createdAt: at('created_at').notNull().defaultNow(),
  // Hanya berubah saat isinya diedit. Review punya waktunya sendiri.
  updatedAt: at('updated_at').notNull().defaultNow(),
  reviewedAt: at('reviewed_at'),
  reviewedBy: uuid('reviewed_by').references(() => users.id),
  createdBy: uuid('created_by').references(() => users.id),
  deletedAt: at('deleted_at'),
}, (t) => [
  check('board_notes_body_check', sql`char_length(${t.body}) between 1 and 255`),
  // Satu catatan per jaringan per hari dijaga database, jadi dua kiriman serentak tetap hanya lolos satu. Yang sudah dihapus tetap dihitung.
  uniqueIndex('board_notes_daily_unique').on(t.network, t.postedOn),
  index('board_notes_status_index').on(t.status, t.createdAt),
  index('board_notes_image_index').on(t.imageId),
  index('board_notes_owner_index').on(t.ownerHash),
]);

/** Kritik dan saran dari pengunjung, hanya dibaca admin. Sengaja tanpa kolom nama dan alamat IP. */
export const feedback = pgTable('feedback', {
  id: id(),
  body: text().notNull(),
  /** Kode harian pencegah spam, lihat FeedbackService. Dikosongkan setelah sehari. */
  sender: text().unique(),
  readAt: at('read_at'),
  readBy: uuid('read_by').references(() => users.id),
  createdAt: at('created_at').notNull().defaultNow(),
  deletedAt: at('deleted_at'),
  deletedBy: uuid('deleted_by').references(() => users.id),
}, (t) => [
  check('feedback_body_check', sql`char_length(${t.body}) between 1 and 1000`),
  index('feedback_created_index').on(t.createdAt),
]);

export const auditLogs = pgTable('audit_logs', {
  id: id(),
  actorId: uuid('actor_id').references(() => users.id),
  action: text().notNull(),
  auditableType: text('auditable_type').notNull(),
  auditableId: uuid('auditable_id'),
  oldValues: jsonb('old_values'),
  newValues: jsonb('new_values'),
  ip: text(),
  userAgent: text('user_agent'),
  requestId: text('request_id'),
  createdAt: at('created_at').notNull().defaultNow(),
}, (t) => [index('audit_logs_auditable_index').on(t.auditableType, t.auditableId), index('audit_logs_created_at_index').on(t.createdAt)]);
