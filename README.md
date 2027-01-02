# Jurnal Pribadi: API

NestJS 12, Drizzle, PostgreSQL 18. Semua alamat diawali `/api/v1`.

## Menjalankan di komputer sendiri

```bash
pnpm install
cp .env.example .env      # isi TOTP_ENCRYPTION_KEY dengan: openssl rand -hex 32
pnpm db:up                # PostgreSQL di 127.0.0.1:5439
pnpm db:migrate
pnpm admin:create         # menampilkan kunci 2FA satu kali
pnpm start:dev            # http://localhost:4000
```

## Pemeriksaan

`pnpm typecheck`, `pnpm lint`, `pnpm test` (fungsi biasa), `pnpm test:e2e` (API dengan PostgreSQL asli, memakai database `jurnal_test`).

## Tempat belajar query

`src/entries/entries.repository.ts` memuat hampir semua query, dengan alasan di komentarnya:

| Konsep | Di mana |
|---|---|
| Subquery `json_agg` untuk relasi banyak | `tagList` |
| `EXISTS` dibanding `JOIN` untuk menyaring | `list` |
| Rentang tanggal yang bisa memakai indeks | `list` |
| Pencarian teks penuh dan `ts_rank` | `list` |
| `GROUP BY` dan `count` | `publicTags`, `publicMonths` |
| Membandingkan pasangan kolom untuk tetangga | `neighbors` |
| Upsert `ON CONFLICT` | `setTags`, `AuthService.isLocked` |
| Jumlah berjalan sampai satu baris | `soFar` |
| `FOR UPDATE` dan penguncian optimistis | `EntriesService.update` |

Query agregasi ada di `src/recap/recap.repository.ts`:

| Konsep | Di mana |
|---|---|
| Deretan tanggal tanpa bolong dengan `row_number()` | `longestStreak` |
| `unnest ... WITH ORDINALITY` untuk menjumlah isi array | `codingByHour` |
| `DISTINCT ON` dan window function | `photos` |
| `array_agg` | `days` |

Lihat rencana eksekusinya dengan `EXPLAIN ANALYZE` di depan query.

## Mengisi portofolio pertama kali

`pnpm portfolio:import <berkas.json>` mengisi profil, proyek, dan pengalaman sekaligus. Perintah ini menolak jalan kalau salah satunya sudah terisi, jadi tulisan dari admin tidak tertimpa. Di server: `docker compose exec -T api node dist/cli/import-portfolio.js /dev/stdin < berkas.json`.

## Memasukkan latihan dari Hevy

Ekspor data dari aplikasi Hevy, lalu jalankan `pnpm hevy:import <workouts.csv>`. Setiap latihan menjadi catatan gym berstatus privat. Perintah ini boleh diulang dengan ekspor yang lebih baru: latihan yang sudah ada dilewati, jadi catatan yang sudah diedit tidak berubah. Pengecualiannya jam dan kalori yang masih kosong. Kalori diperkirakan dari durasi dan `BODY_WEIGHT_KG` di `.env` (3,5 MET x kg x jam). Foto tidak ada di dalam CSV, tambahkan lewat admin.

## Mencatat hari ngoding

`pnpm coding:import --since 2026-12-01 --author namaku --publish ~/projects` membuat satu catatan Kode per hari dari waktu commit di repo lokal, ditambah lama layar menyala kalau dijalankan di Mac. Tanpa `--publish`, catatannya privat. Nama proyek dan pesan commit tidak dibaca. Menitnya juga disimpan untuk grafik di beranda. Boleh diulang: angka hari itu diperbarui, kecuali catatannya sudah diedit di admin.

## Alamat API

Detail dibungkus `{ data }`, daftar `{ data, meta }`, galat `{ error: { code, message, details, request_id } }`.

| Metode | Alamat | Akses |
|---|---|---|
| GET | `/health` | publik |
| GET | `/entries?page&per_page&category&tag&month&search&gallery` | publik |
| GET | `/entries/:slug` | publik |
| GET | `/entries/:slug/neighbors` | publik, catatan sebelum dan sesudahnya di kategori yang sama |
| GET | `/on-this-day?date=YYYY-MM-DD` | publik, catatan di tanggal yang sama dari tahun sebelumnya |
| GET | `/recap`, `/recap/:year` | publik, tahun yang punya catatan dan rekapnya |
| GET | `/gym-progress` | publik, set terberat per latihan untuk tiap gerakan, dibaca dari isi catatan gym |
| GET | `/profile`, `/experiences` | publik |
| GET | `/projects`, `/projects/:slug` | publik |
| GET | `/tags`, `/archive-months`, `/categories` | publik |
| GET | `/daily-hours?month=YYYY-MM` | publik, menit ngoding dan layar per jam untuk tiap hari di bulan itu |
| GET | `/weather` | publik, cuaca Sukodono dari Open-Meteo, disimpan 15 menit, null kalau sumbernya mati |
| GET | `/media/:id` | publik kalau dipakai catatan atau proyek publik, atau profil |
| POST | `/auth/login`, `/auth/logout` | login 10 kali per menit per IP |
| GET | `/auth/me` | admin |
| GET, POST | `/admin/entries` | admin |
| GET, PATCH, DELETE | `/admin/entries/:id` | admin, PATCH wajib membawa `updated_at` |
| GET, POST | `/admin/categories` | admin |
| GET, PUT, DELETE | `/admin/categories/:id` | admin, kategori yang masih dipakai tidak bisa dihapus |
| GET, POST | `/admin/books` | admin, progresnya dijumlah dari `pages_read` semua catatan |
| GET, PUT, DELETE | `/admin/books/:id` | admin, buku yang masih dipakai catatan tidak bisa dihapus |
| GET, POST | `/admin/courses` | admin, progresnya dijumlah dari `lessons_passed` dan `minutes_studied` semua catatan |
| GET, PUT, DELETE | `/admin/courses/:id` | admin, mata kuliah yang masih dipakai catatan tidak bisa dihapus |
| GET, PUT | `/admin/profile` | admin |
| GET, POST | `/admin/projects` | admin |
| POST | `/admin/experiences` | admin |
| GET, PUT, DELETE | `/admin/projects/:id`, `/admin/experiences/:id` | admin, PUT wajib membawa `updated_at` |
| POST | `/admin/media` | admin, multipart `file` dan `alt` |

Permintaan selain GET harus membawa `Origin` yang sama dengan `WEB_ORIGIN`.

## Keamanan login

- 5 kali gagal dari satu jaringan mengunci jaringan itu 60 detik. Penguncian tidak berlaku untuk seluruh akun, karena orang lain bisa memakainya untuk mengunci pemilik akun.
- Kode 2FA dibatasi 10 kali per 15 menit dari semua jaringan, dihitung setelah kata sandi benar.
- Kata sandi minimal 12 karakter, dan bisa diganti di `/admin/profil`. Lupa kata sandi atau kehilangan aplikasi 2FA: jalankan lagi `admin:create` dengan email yang sama.

## Produksi

Lihat `deploy/`. Folder `backend` dan `frontend` diletakkan bersebelahan di server.

```bash
cd backend/deploy
cp .env.example .env && chmod 600 .env    # lalu isi
docker compose -f compose.prod.yml up -d --build
docker compose -f compose.prod.yml exec api node dist/cli/create-admin.js
```

Server dengan RAM 2 GB bisa kehabisan memori saat membangun image. Bangun di komputer lain, lalu kirim hasilnya:

```bash
docker buildx build --platform linux/amd64 -t jurnal-api --load backend
docker buildx build --platform linux/amd64 -t jurnal-web --load frontend
docker save jurnal-api jurnal-web | gzip | ssh user@server 'gunzip | docker load'
ssh user@server 'cd /srv/jurnal/backend/deploy && docker compose -f compose.prod.yml up -d --no-build'
```

Dashboard Umami tidak terbuka ke internet. Dari komputermu jalankan `ssh -L 3001:127.0.0.1:3001 user@server`, buka `http://localhost:3001`, masuk dengan `admin` / `umami`, lalu **langsung ganti kata sandinya**. Daftarkan website, salin ID-nya ke `UMAMI_WEBSITE_ID`, lalu ulangi perintah `up`.

Email untuk admin saat ada catatan Mading yang perlu direview: buat [sandi aplikasi](https://myaccount.google.com/apppasswords) di akun Gmail pengirim, lalu jalankan `deploy/atur-email.sh user@server` dari komputermu. Skripnya mengisi `.env` server, menyalakan ulang API, dan mengirim email percobaan. Tanpa pengaturan ini tidak ada email yang dikirim.

Backup harian: `15 3 * * * /path/backend/deploy/backup.sh`. Hasilnya masih di server yang sama, jadi salin ke komputermu dengan `deploy/ambil-backup.sh user@server`. Skripnya mengecek SHA-256 tiap berkas, menyimpannya 90 hari di `~/Backups/db-log`, dan menolak jalan kalau FileVault mati.
