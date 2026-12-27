import { loadEnv } from '../config/env.js';
import { runMigrations } from '../database/migrate.js';

await runMigrations(loadEnv().DATABASE_URL);
console.log('Migrasi selesai.');
