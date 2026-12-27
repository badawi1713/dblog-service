import { describe, expect, it } from 'vitest';
import { codingDays, describeCoding, screenHours } from './coding.js';

const at = (day: number, hour: number, minute = 0) => new Date(2026, 11, day, hour, minute).getTime() / 1000;

describe('catatan ngoding', () => {
  it('menghitung jam per hari, memisahkan sesi, dan melewati commit kembar', () => {
    // Sesi pertama 30 menit persiapan + 40 menit, sesi kedua 30 menit persiapan.
    const days = codingDays([at(2, 14), at(1, 9), at(1, 9, 40), at(1, 9, 40), at(1, 13)], new Map([['2026-12-02', 4]]));
    expect(days).toEqual([
      { date: '2026-12-01', commits: 3, hours: 100 / 60, screenHours: null },
      { date: '2026-12-02', commits: 1, hours: 0.5, screenHours: 4 },
    ]);
    expect(describeCoding(days[0]!)).toMatchObject({ slug: 'ngoding-2026-12-01', excerpt: 'Sekitar 1,7 jam, 3 commit.' });
    expect(describeCoding(days[1]!).excerpt).toBe('Sekitar 0,5 jam, 1 commit. Layar laptop menyala 4 jam.');
  });

  it('membaca lama layar menyala, dan membaginya saat lewat tengah malam', () => {
    const offset = -new Date(2026, 11, 2).getTimezoneOffset();
    const zone = `${offset < 0 ? '-' : '+'}${String(Math.floor(Math.abs(offset) / 60)).padStart(2, '0')}${String(Math.abs(offset) % 60).padStart(2, '0')}`;
    const line = (time: string, state: string) => `2026-12-${time} ${zone} Notification        \tDisplay is turned ${state}`;
    const log = [line('01 20:00:00', 'on'), line('01 21:00:00', 'off'), line('02 10:00:00', 'on'), line('02 10:30:00', 'on'), line('02 12:00:00', 'off'), line('02 23:00:00', 'on'), line('03 01:00:00', 'off'), line('03 08:00:00', 'on')].join('\n');
    expect([...screenHours(log, new Date(2026, 11, 3, 9))]).toEqual([['2026-12-02', 3], ['2026-12-03', 2]]);
    expect(screenHours('').size).toBe(0);
  });
});
