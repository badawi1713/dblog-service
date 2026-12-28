import { Controller, Get, Inject, Module, NotFoundException, Param } from '@nestjs/common';
import { z } from 'zod';
import { ZodPipe } from '../common/zod.pipe.js';
import { readExercises } from '../entries/exercises.js';
import { RecapRepository } from './recap.repository.js';

const yearSchema = z.string().regex(/^20\d{2}$/, 'Tulis tahun sebagai YYYY.').transform(Number);

/** Gerakan yang paling sering dilakukan, dihitung per latihan. */
function favoriteExercise(workouts: { name: string }[][]) {
  const counts = new Map<string, number>();
  for (const name of workouts.flatMap((exercises) => [...new Set(exercises.map((exercise) => exercise.name))])) counts.set(name, (counts.get(name) ?? 0) + 1);
  const [top] = [...counts].toSorted((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  return top ? { name: top[0], count: top[1] } : null;
}

@Controller('recap')
export class RecapController {
  constructor(@Inject(RecapRepository) private readonly repo: RecapRepository) {}

  /** Tahun yang punya catatan publik, terbaru dulu. */
  @Get()
  async years() {
    return { data: await this.repo.years() };
  }

  @Get(':year')
  async get(@Param('year', new ZodPipe(yearSchema)) year: number) {
    const categories = await this.repo.categories(year);
    if (categories.length === 0) throw new NotFoundException();
    const [days, streak, byHour, busiest, gym, photos] = await Promise.all([
      this.repo.days(year), this.repo.longestStreak(year), this.repo.codingByHour(year), this.repo.busiestCodingDay(year), this.repo.gym(year), this.repo.photos(year),
    ]);
    const workouts = gym.map(({ body }) => readExercises(body));
    return {
      data: {
        year,
        total: categories.reduce((sum, { count }) => sum + count, 0),
        categories, days, streak, photos,
        coding: busiest && { minutes: byHour.reduce((sum, minutes) => sum + minutes, 0), by_hour: byHour, busiest },
        gym: gym.length === 0 ? null : {
          workouts: gym.length,
          sets: workouts.flat().reduce((sum, { sets }) => sum + sets, 0),
          calories: gym.reduce((sum, { calories }) => sum + (calories ?? 0), 0) || null,
          favorite: favoriteExercise(workouts),
        },
      },
    };
  }
}

@Module({ controllers: [RecapController], providers: [RecapRepository] })
export class RecapModule {}
