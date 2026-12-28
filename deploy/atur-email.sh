#!/bin/bash
# Mengatur email notifikasi Mading di server. Jalankan dari komputermu: deploy/atur-email.sh user@server [email tujuan]
# Sandinya dikirim lewat SSH langsung ke .env server, tidak dicetak dan tidak disimpan di komputer ini.
set -euo pipefail
server="${1:?Sebutkan servernya, misalnya root@202.0.2.1}"
email='^[^[:space:]@"$`\\]+@[^[:space:]@"$`\\]+\.[A-Za-z]+$'
stop() { echo "$1 Belum ada yang berubah."; exit 1; }
to="${2:-}"
[ -n "$to" ] || read -rp "Email tujuan notifikasi: " to
[[ "$to" =~ $email ]] || stop "Alamat tujuannya tidak sah."
echo "Notifikasi dikirim ke: $to"
read -rp "Akun Gmail pengirim: " from
[[ "$from" =~ $email ]] || stop "Alamat pengirimnya tidak sah."
read -rsp "Sandi aplikasi 16 huruf (tidak kelihatan saat diketik): " pass; echo
pass="${pass//[[:space:]]/}"
[[ "$pass" =~ ^[a-z]{16}$ ]] || stop "Sandi aplikasi harus 16 huruf kecil."
printf 'MAIL_USER=%s\nMAIL_PASSWORD=%s\nNOTIFY_EMAIL=%s\n' "$from" "$pass" "$to" | ssh "$server" '
  set -e; umask 077; cd /srv/jurnal/backend/deploy
  { grep -vE "^(MAIL_USER|MAIL_PASSWORD|NOTIFY_EMAIL)=" .env; cat; } > .env.baru
  mv .env.baru .env
  docker compose -f compose.prod.yml up -d --no-build --no-deps --wait api </dev/null 2>&1 | tail -1
  docker compose -f compose.prod.yml exec -T api node dist/cli/test-mail.js </dev/null'
