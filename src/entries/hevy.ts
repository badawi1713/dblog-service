import { toSlug } from './slug.js';

export interface HevyEntry { slug: string; title: string; date: string; time: string; minutes: number; excerpt: string; body: string }

const COLUMNS = ['title', 'start_time', 'end_time', 'exercise_title', 'set_type', 'weight_kg', 'reps', 'distance_km', 'duration_seconds'] as const;
type Row = Record<(typeof COLUMNS)[number], string>;
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const SET_TYPES: Record<string, string> = { warmup: ' pemanasan', dropset: ' dropset', failure: ' sampai gagal' };

/** Latihan beban intensitas biasa, dari Compendium of Physical Activities. */
const LIFTING_MET = 3.5;

/** Perkiraan kasar: MET x berat badan x jam. Dibulatkan ke puluhan, supaya tidak terlihat lebih teliti dari kenyataannya. */
export const estimateCalories = (minutes: number, bodyWeightKg: number) => Math.round((LIFTING_MET * bodyWeightKg * minutes) / 60 / 10) * 10 || null;

/** Pembaca CSV kecil: tanda kutip, koma, dan baris baru di dalam kutip. */
function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  const source = text.replace(/^\uFEFF/, '').replace(/\r\n/g, '\n');
  for (let i = 0; i < source.length; i += 1) {
    const char = source[i]!;
    if (quoted) {
      if (char !== '"') cell += char;
      else if (source[i + 1] === '"') { cell += '"'; i += 1; } else quoted = false;
    } else if (char === '"') quoted = true;
    else if (char === ',') { row.push(cell); cell = ''; } else if (char === '\n') { rows.push([...row, cell]); row = []; cell = ''; } else cell += char;
  }
  if (cell || row.length > 0) rows.push([...row, cell]);
  return rows.filter((cells) => cells.some(Boolean));
}

/** Hevy menulis waktu setempat, misalnya "26 Dec 2026, 15:28". */
function parseTime(value: string): { date: string; time: number } {
  const [, day, name, year, hour, minute] = /^(\d{1,2}) (\w{3}) (\d{4}), (\d{1,2}):(\d{2})$/.exec(value) ?? [];
  const month = MONTHS.indexOf(name ?? '');
  if (!day || month < 0) throw new Error(`Waktu tidak dikenali: "${value}".`);
  const time = Date.UTC(Number(year), month, Number(day), Number(hour), Number(minute));
  return { date: new Date(time).toISOString().slice(0, 10), time };
}

const escapeMarkdown = (text: string) => text.replace(/[\\`*_[\]]/g, '\\$&');

function describeSet(row: Row): string {
  const assisted = row.exercise_title.includes('(Assisted)') ? 'bantuan ' : '';
  return [
    row.reps && `${row.reps} repetisi`,
    row.weight_kg && `${assisted}${row.weight_kg.replace('.', ',')} kg`,
    row.distance_km && `${row.distance_km.replace('.', ',')} km`,
    row.duration_seconds && `${row.duration_seconds} detik`,
  ].filter(Boolean).join(', ');
}

/** Mengubah berkas ekspor Hevy menjadi catatan, dari latihan paling lama. */
export function readHevyCsv(text: string): HevyEntry[] {
  const [header = [], ...lines] = parseCsv(text);
  const missing = COLUMNS.filter((name) => !header.includes(name));
  if (missing.length > 0) throw new Error(`Ini bukan ekspor Hevy dalam kilogram. Kolom yang tidak ada: ${missing.join(', ')}.`);
  const workouts = new Map<string, Row[]>();
  for (const cells of lines) {
    const row = Object.fromEntries(COLUMNS.map((name) => [name, (cells[header.indexOf(name)] ?? '').trim()])) as Row;
    const key = JSON.stringify([row.start_time, row.title]);
    workouts.set(key, [...(workouts.get(key) ?? []), row]);
  }
  return [...workouts.values()]
    .map((rows) => ({ rows, start: parseTime(rows[0]!.start_time), end: parseTime(rows[0]!.end_time) }))
    .toSorted((a, b) => a.start.time - b.start.time)
    .map(({ rows, start, end }) => {
      const exercises = new Map<string, { text: string; count: number }[]>();
      for (const row of rows) {
        const groups = exercises.get(row.exercise_title) ?? [];
        const text = [`set${SET_TYPES[row.set_type] ?? ''}`, describeSet(row)].filter(Boolean).join(', ');
        const last = groups.at(-1);
        if (last?.text === text) last.count += 1;
        else groups.push({ text, count: 1 });
        exercises.set(row.exercise_title, groups);
      }
      const title = rows[0]!.title || 'Latihan';
      const minutes = Math.round((end.time - start.time) / 60_000);
      return {
        slug: toSlug(`gym-${start.date}-${title}`),
        title,
        date: start.date,
        time: new Date(start.time).toISOString().slice(11, 16),
        minutes,
        excerpt: `${exercises.size} latihan, ${rows.length} set, ${minutes} menit.`,
        body: ['## Latihan', '', ...[...exercises].map(([name, groups]) => `- **${escapeMarkdown(name)}:** ${groups.map((g) => `${g.count} ${g.text}`).join('; ')}`)].join('\n'),
      };
    });
}
