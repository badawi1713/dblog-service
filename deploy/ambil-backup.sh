#!/bin/bash
# Menyalin backup dari server ke Mac ini, supaya tetap ada walau servernya hilang. Jalankan: deploy/ambil-backup.sh user@server [folder tujuan]
# Salinannya dilindungi FileVault, jadi skrip ini menolak jalan kalau FileVault mati. Di server tidak ada yang diubah.
set -euo pipefail
umask 077
server="${1:?Sebutkan servernya, misalnya root@202.0.2.1}"
target="${2:-$HOME/Backups/db-log}"
source="${BACKUP_DIR:-/srv/backup/jurnal}"
keep_days=90
stop() { echo "$1" >&2; exit 1; }

fdesetup status | grep -q 'FileVault is On' || stop "FileVault mati, jadi salinannya tidak terenkripsi. Nyalakan dulu di System Settings, Privacy & Security."
mkdir -p "$target/masuk" "$target/simpan"

# Berkas yang sudah tersimpan tidak diambil lagi dan tidak pernah ditimpa. Yang gagal di tengah tetap di folder masuk.
rsync -rt --exclude '*.part' --compare-dest="$target/simpan/" "$server:$source/daily/" "$target/masuk/"

cd "$target/masuk"
for sum in *.sha256; do
  [ -e "$sum" ] || break
  file="${sum%.sha256}"
  # Kalau isinya sudah tersimpan di percobaan sebelumnya, yang dicek adalah salinan itu.
  [ -e "$file" ] || [ ! -e "../simpan/$file" ] || { mv "$sum" ../simpan/; continue; }
  # Yang rusak dibuang dari folder masuk, supaya percobaan berikutnya mengambilnya lagi dari server.
  shasum -a 256 -c "$sum" >/dev/null 2>&1 || { rm -f "$file" "$sum"; stop "Backup $file rusak atau belum lengkap, dan diambil lagi saat skrip ini diulang. Salinan lama masih ada di $target/simpan."; }
  mv "$file" "$sum" ../simpan/
done

cd "$target/simpan"
for kind in jurnal_db umami_db jurnal_files; do
  [ -n "$(find . -name "${kind}_*" ! -name '*.sha256' -mtime -2 | head -1)" ] || stop "Backup $kind terbaru sudah lebih dari 2 hari. Cek cron backup.sh di server."
done
# Baru dihapus setelah semua pemeriksaan lolos, jadi yang lama tidak hilang selama yang baru bermasalah.
find . -type f -mtime "+$keep_days" -delete
echo "Backup tersimpan di $target/simpan, terbaru: $(ls jurnal_db_*.dump | tail -1)"
