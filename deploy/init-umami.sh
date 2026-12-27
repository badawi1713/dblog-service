#!/bin/sh
# Berjalan sekali saat database pertama dibuat. Umami mendapat user dan database sendiri,
# jadi celah di Umami tidak membuka catatan privat.
set -eu
psql -v ON_ERROR_STOP=1 -v pw="$UMAMI_DB_PASSWORD" --username "$POSTGRES_USER" --dbname "$POSTGRES_DB" <<'SQL'
create role umami login password :'pw';
create database umami owner umami;
revoke connect on database jurnal from public;
revoke connect on database umami from public;
SQL
