/** Satu gerakan dalam satu latihan, dari set terberatnya. */
export interface ExerciseResult { name: string; assisted: boolean; sets: number; weight: number | null; reps: number }

const number = (text: string | undefined) => (text ? Number(text.replace(',', '.')) : null);

/** Di gerakan bantuan, angka yang lebih kecil berarti lebih berat dikerjakan. */
export function isBetter(a: Pick<ExerciseResult, 'weight' | 'reps'>, b: Pick<ExerciseResult, 'weight' | 'reps'>, assisted: boolean): boolean {
  const [own, other] = [a.weight ?? 0, b.weight ?? 0];
  if (own !== other) return assisted ? own < other : own > other;
  return a.reps > b.reps;
}

/**
 * Membaca isi catatan gym yang ditulis readHevyCsv: "- **Leg Press:** 3 set, 15 repetisi, 60 kg; 1 set, ...".
 * Baris yang ditulis dengan pola lain dilewati. Pemanasan ikut dihitung setnya, tapi tidak menjadi set terberat.
 */
export function readExercises(body: string): ExerciseResult[] {
  return [...body.matchAll(/^- \*\*(.+?):\*\* (.+)$/gm)].flatMap(([, name, text]) => {
    const groups = [...text!.matchAll(/(?:^|; )(\d+) set( pemanasan)?[^,;]*, (\d+) repetisi(?:, (bantuan )?(\d+(?:,\d+)?) kg)?/g)]
      .map(([, sets, warmup, reps, assisted, weight]) => ({ sets: Number(sets), warmup: Boolean(warmup), reps: Number(reps), assisted: Boolean(assisted), weight: number(weight) }));
    const work = groups.filter(({ warmup }) => !warmup);
    if (work.length === 0) return [];
    const assisted = work.some((group) => group.assisted);
    const best = work.reduce((top, group) => (isBetter(group, top, assisted) ? group : top));
    return [{ name: name!.replace(/\\([\\`*_[\]])/g, '$1'), assisted, sets: groups.reduce((sum, { sets }) => sum + sets, 0), weight: best.weight, reps: best.reps }];
  });
}
