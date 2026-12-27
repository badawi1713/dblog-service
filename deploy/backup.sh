#!/bin/sh
# Backup harian database dan gambar: 7 harian dan 4 mingguan. Jalankan lewat cron di server.
# Salinan di server yang sama belum cukup. Salin juga BACKUP_DIR ke tempat lain dalam keadaan terenkripsi.
set -eu
umask 077
cd "$(dirname "$0")"
dir="${BACKUP_DIR:-/srv/backup/jurnal}"
stamp="$(date +%Y%m%d-%H%M)"
mkdir -p "$dir/daily" "$dir/weekly"

# Ditulis ke .part dulu, supaya backup yang gagal di tengah tidak terlihat seperti backup yang baik.
save() {
  name="$1"; shift
  docker compose -f compose.prod.yml exec -T "$@" > "$dir/daily/$name.part"
  test -s "$dir/daily/$name.part"
  mv "$dir/daily/$name.part" "$dir/daily/$name"
  (cd "$dir/daily" && sha256sum "$name" > "$name.sha256")
  if [ "$(date +%u)" = 7 ]; then cp "$dir/daily/$name" "$dir/daily/$name.sha256" "$dir/weekly/"; fi
}

save "jurnal_db_$stamp.dump" db pg_dump -Fc -U jurnal jurnal
save "umami_db_$stamp.dump" db pg_dump -Fc -U jurnal umami
save "jurnal_files_$stamp.tar.gz" api tar -czf - -C /data media

find "$dir/daily" -type f -mtime +7 -delete
find "$dir/weekly" -type f -mtime +28 -delete
echo "Backup $stamp selesai."
