import { Client } from 'pg';
import { runMigrations } from '../src/database/migrate.js';
import { ADMIN_URL, TEST_URL } from './env.js';

/** Database tes dibuat ulang setiap kali, terpisah dari database pengembangan. */
export default async function setup() {
  const client = new Client({ connectionString: ADMIN_URL });
  await client.connect();
  await client.query('drop database if exists jurnal_test with (force)');
  await client.query('create database jurnal_test');
  await client.end();
  await runMigrations(TEST_URL);
}
