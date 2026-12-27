import { readFileSync } from 'node:fs';
import { count } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';
import { z } from 'zod';
import { loadEnv } from '../config/env.js';
import * as schema from '../database/schema.js';
import { nextFreeSlug, toSlug } from '../entries/slug.js';
import { createExperienceSchema, createProjectSchema, profileSchema } from '../portfolio/portfolio.dto.js';

/** Mengisi profil, proyek, dan pengalaman sekali di awal. Aturannya sama dengan API; gambar ditambahkan lewat admin. */
const fileSchema = z.strictObject({
  profile: profileSchema.omit({ photo_id: true, updated_at: true }),
  projects: z.array(createProjectSchema.omit({ cover_id: true })),
  experiences: z.array(createExperienceSchema),
});

const path = process.argv[2];
if (!path) {
  console.error('Tulis alamat berkasnya, misalnya: pnpm portfolio:import ../dev-docs/knowledge/portfolio.json');
  process.exit(1);
}
const parsed = fileSchema.safeParse(JSON.parse(readFileSync(path, 'utf8')));
if (!parsed.success) {
  console.error(z.prettifyError(parsed.error));
  process.exit(1);
}
const { profile, projects, experiences } = parsed.data;

const pool = new Pool({ connectionString: loadEnv().DATABASE_URL, max: 1 });
try {
  await drizzle(pool, { schema }).transaction(async (tx) => {
    // Tulisan yang sudah diedit di admin tidak boleh tertimpa. Data yang sudah dihapus tetap dihitung.
    for (const table of [schema.profile, schema.projects, schema.experiences]) {
      const [row] = await tx.select({ value: count() }).from(table);
      if (row!.value > 0) throw new Error('Profil, proyek, atau pengalaman sudah terisi. Tidak ada yang diubah; lanjutkan lewat admin.');
    }
    await tx.insert(schema.profile).values({ name: profile.name, headline: profile.headline, intro: profile.intro, aboutMd: profile.about_md, skills: profile.skills, links: profile.links });
    const slugs = new Set<string>();
    for (const { body_md, repo_url, ...project } of projects) {
      const slug = nextFreeSlug(toSlug(project.title) || 'proyek', slugs);
      slugs.add(slug);
      await tx.insert(schema.projects).values({ ...project, slug, bodyMd: body_md, repoUrl: repo_url, publishedAt: project.status === 'publik' ? new Date() : null });
    }
    if (experiences.length > 0) {
      await tx.insert(schema.experiences).values(experiences.map(({ started, ended, ...rest }) => ({ ...rest, startedOn: `${started}-01`, endedOn: ended ? `${ended}-01` : null })));
    }
  });
  console.log(`Tersimpan: 1 profil, ${projects.length} proyek, ${experiences.length} pengalaman.`);
} catch (error) {
  // Galat database bisa memuat isi baris, jadi yang ditulis hanya pesan singkatnya.
  console.error(error instanceof Error && !('query' in error) ? error.message : 'Gagal menyimpan ke database. Sudah menjalankan pnpm db:migrate?');
  process.exitCode = 1;
} finally {
  await pool.end();
}
