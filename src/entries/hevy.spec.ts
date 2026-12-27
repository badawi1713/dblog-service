import { describe, expect, it } from 'vitest';
import { estimateCalories, readHevyCsv } from './hevy.js';

const header = '"title","start_time","end_time","description","exercise_title","superset_id","exercise_notes","set_index","set_type","weight_kg","reps","distance_km","duration_seconds","rpe"';
const set = (title: string, start: string, end: string, exercise: string, type: string, kg: string, reps: string, seconds = '') =>
  `"${title}","${start}","${end}","","${exercise}",,"",0,"${type}",${kg},${reps},,${seconds},`;

describe('readHevyCsv', () => {
  it('menggabungkan set yang sama dan mengurutkan dari yang paling lama', () => {
    const entries = readHevyCsv([header,
      set('Back Day', '6 Dec 2026, 23:29', '7 Dec 2026, 00:52', 'Pull Up (Assisted)', 'normal', '75', '12'),
      set('Back Day', '6 Dec 2026, 23:29', '7 Dec 2026, 00:52', 'Pull Up (Assisted)', 'normal', '75', '12'),
      set('Back Day', '6 Dec 2026, 23:29', '7 Dec 2026, 00:52', 'Goblet Squat', 'warmup', '12.5', '10'),
      set('Day 1', '10 Mar 2026, 22:39', '10 Mar 2026, 23:12', 'Plank', 'normal', '', '', '60'),
    ].join('\n'));
    expect(entries).toEqual([
      { slug: 'gym-2026-03-10-day-1', title: 'Day 1', date: '2026-03-10', time: '22:39', minutes: 33, excerpt: '1 latihan, 1 set, 33 menit.', body: '## Latihan\n\n- **Plank:** 1 set, 60 detik' },
      { slug: 'gym-2026-12-06-back-day', title: 'Back Day', date: '2026-12-06', time: '23:29', minutes: 83, excerpt: '2 latihan, 3 set, 83 menit.',
        body: '## Latihan\n\n- **Pull Up (Assisted):** 2 set, 12 repetisi, bantuan 75 kg\n- **Goblet Squat:** 1 set pemanasan, 10 repetisi, 12,5 kg' },
    ]);
  });

  it('membaca kutip, koma, dan baris baru di dalam judul, serta mengamankan Markdown', () => {
    const [entry] = readHevyCsv(`\uFEFF${header}\r\n${set('Dada, ""berat""\nsekali', '1 Jan 2026, 06:00', '1 Jan 2026, 06:30', '[klik](x) *a*', 'normal', '10', '5')}\r\n`);
    expect(entry!.title).toBe('Dada, "berat"\nsekali');
    expect(entry!.body).toContain('**\\[klik\\](x) \\*a\\*:** 1 set, 5 repetisi, 10 kg');
  });

  it('memperkirakan kalori, dibulatkan ke puluhan', () => {
    expect(estimateCalories(60, 100)).toBe(350);
    expect(estimateCalories(43, 70)).toBe(180);
    expect(estimateCalories(0, 70)).toBeNull();
  });

  it('menolak berkas lain dan waktu yang tidak dikenali', () => {
    expect(() => readHevyCsv('a,b\n1,2')).toThrow('bukan ekspor Hevy');
    expect(() => readHevyCsv(`${header}\n${set('A', '2026-01-01', '2026-01-01', 'B', 'normal', '1', '1')}`)).toThrow('Waktu tidak dikenali');
  });
});
