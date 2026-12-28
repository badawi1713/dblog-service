import { Controller, Get, Inject, Module } from '@nestjs/common';
import { and, asc, eq } from 'drizzle-orm';
import { DB, type Database } from '../database/database.module.js';
import { categories, entries } from '../database/schema.js';
import { isPublic } from '../entries/entries.repository.js';
import { type ExerciseResult, isBetter, readExercises } from '../entries/exercises.js';

export interface GymSession { date: string; slug: string; sets: number; weight: number | null; reps: number }
interface Exercise { name: string; assisted: boolean; sessions: GymSession[]; best: GymSession }

/** Mengelompokkan latihan per gerakan. Masukannya harus urut dari yang terlama, jadi rekor yang disamai tetap milik tanggal pertama. */
export function groupExercises(workouts: { date: string; slug: string; results: ExerciseResult[] }[]): Exercise[] {
  const all = new Map<string, Exercise>();
  for (const { date, slug, results } of workouts) {
    for (const { name, assisted, sets, weight, reps } of results) {
      const session = { date, slug, sets, weight, reps };
      const known = all.get(name);
      if (!known) { all.set(name, { name, assisted, sessions: [session], best: session }); continue; }
      known.sessions.push(session);
      if (isBetter(session, known.best, assisted)) known.best = session;
    }
  }
  return [...all.values()].toSorted((a, b) => b.sessions.length - a.sessions.length || a.name.localeCompare(b.name));
}

@Controller('gym-progress')
export class GymController {
  constructor(@Inject(DB) private readonly db: Database) {}

  /** Isi catatannya dibaca di sini, bukan di SQL, supaya polanya cukup ditulis dan dites sekali. */
  @Get()
  async progress() {
    const rows = await this.db.select({ date: entries.entryDate, slug: entries.slug, body: entries.bodyMd }).from(entries)
      .innerJoin(categories, eq(categories.id, entries.categoryId))
      .where(and(isPublic, eq(categories.slug, 'gym')))
      .orderBy(asc(entries.entryDate), asc(entries.number));
    return { data: groupExercises(rows.map(({ date, slug, body }) => ({ date, slug, results: readExercises(body) }))) };
  }
}

@Module({ controllers: [GymController] })
export class GymModule {}
