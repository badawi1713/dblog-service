import { describe, expect, it } from 'vitest';
import { readExercises } from './exercises.js';
import { readHevyCsv } from './hevy.js';

describe('readExercises', () => {
  it('mengambil set terberat, dan repetisi terbanyak kalau bebannya sama', () => {
    expect(readExercises('## Latihan\n\n- **Squat:** 2 set, 12 repetisi, 15 kg; 1 set, 8 repetisi, 17,5 kg; 1 set, 10 repetisi, 17,5 kg')).toEqual([{ name: 'Squat', assisted: false, sets: 4, weight: 17.5, reps: 10 }]);
  });

  it('menganggap bantuan yang lebih kecil lebih berat', () => {
    expect(readExercises('- **Pull Up (Assisted):** 2 set, 10 repetisi, bantuan 40 kg; 1 set, 6 repetisi, bantuan 32,5 kg')).toEqual([{ name: 'Pull Up (Assisted)', assisted: true, sets: 3, weight: 32.5, reps: 6 }]);
  });

  it('tidak memakai pemanasan sebagai set terberat, dan menerima gerakan tanpa beban', () => {
    expect(readExercises('- **Bench:** 1 set pemanasan, 5 repetisi, 90 kg; 3 set sampai gagal, 8 repetisi, 40 kg\n- **Push Up:** 3 set, 20 repetisi')).toMatchObject([{ sets: 4, weight: 40, reps: 8 }, { name: 'Push Up', weight: null, reps: 20 }]);
  });

  it('melewati tulisan bebas dan gerakan yang hanya punya durasi', () => {
    expect(readExercises('Hari ini capek.\n- **Catatan:** istirahat dulu\n- **Plank:** 3 set, 60 detik')).toEqual([]);
  });

  // Kalau tulisan impornya berubah, pembacanya harus ikut berubah.
  it('bisa membaca hasil impor Hevy', () => {
    const csv = ['title,start_time,end_time,exercise_title,set_type,weight_kg,reps,distance_km,duration_seconds',
      '"Pull","26 Dec 2026, 15:28","26 Dec 2026, 16:28","Row [Bar_Grip]","warmup","20","12","",""',
      '"Pull","26 Dec 2026, 15:28","26 Dec 2026, 16:28","Row [Bar_Grip]","normal","42.5","10","",""',
      '"Pull","26 Dec 2026, 15:28","26 Dec 2026, 16:28","Chest Dip (Assisted)","normal","30","8","",""'].join('\n');
    expect(readExercises(readHevyCsv(csv)[0]!.body)).toEqual([
      { name: 'Row [Bar_Grip]', assisted: false, sets: 2, weight: 42.5, reps: 10 },
      { name: 'Chest Dip (Assisted)', assisted: true, sets: 1, weight: 30, reps: 8 },
    ]);
  });
});
