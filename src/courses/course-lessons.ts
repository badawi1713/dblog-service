import { and, eq, isNull, ne, sql } from 'drizzle-orm';
import type { Executor } from '../audit/audit.service.js';
import { DetailedException } from '../common/error.filter.js';
import { courses, entries } from '../database/schema.js';

/** Memastikan isian belajar punya mata kuliah, dan total yang lulus tidak melebihi jumlah pertemuannya. */
export async function reserveLessons({ course_id, lessons_passed, minutes_studied }: { course_id: string | null; lessons_passed: number | null; minutes_studied: number | null }, entryId: string | null, tx: Executor) {
  if (!course_id) {
    if (lessons_passed !== null || minutes_studied !== null) throw new DetailedException(422, { course_id: ['Pilih mata kuliahnya dulu.'] });
    return;
  }
  // FOR UPDATE membuat dua catatan untuk mata kuliah yang sama bergantian, jadi jumlahnya tidak bisa lewat bersama-sama.
  const [course] = await tx.select({ lessons: courses.lessons }).from(courses).where(and(eq(courses.id, course_id), isNull(courses.deletedAt))).for('update');
  if (!course) throw new DetailedException(422, { course_id: ['Mata kuliahnya sudah nggak ada. Pilih yang lain.'] });
  if (course.lessons === null || lessons_passed === null) return;
  const [row] = await tx.select({ passed: sql<number>`coalesce(sum(${entries.lessonsPassed}), 0)::int` }).from(entries)
    .where(and(eq(entries.courseId, course_id), isNull(entries.deletedAt), entryId ? ne(entries.id, entryId) : undefined));
  const left = course.lessons - row!.passed;
  if (lessons_passed > left) throw new DetailedException(422, { lessons_passed: [left > 0 ? `Sisanya tinggal ${left} pertemuan.` : 'Semua pertemuannya sudah lulus.'] });
}
