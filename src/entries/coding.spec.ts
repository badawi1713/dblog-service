import { describe, expect, it } from 'vitest';
import { codingDays, describeCoding, screenTime } from './coding.js';

const at = (day: number, hour: number, minute = 0) => new Date(2026, 11, day, hour, minute).getTime() / 1000;
const hourly = (minutes: Record<number, number>) => Array.from({ length: 24 }, (_, hour) => minutes[hour] ?? 0);

describe('catatan ngoding', () => {
  it('menghitung menit per jam, memisahkan sesi, dan melewati commit kembar', () => {
    // Sesi pertama 30 menit persiapan + 40 menit, sesi kedua 30 menit persiapan.
    const days = codingDays([at(2, 14), at(1, 9), at(1, 9, 40), at(1, 9, 40), at(1, 13)], new Map([['2026-12-02', hourly({ 13: 60, 14: 60, 15: 60, 16: 60 })]]));
    expect(days).toEqual([
      { date: '2026-12-01', commits: 3, coding: hourly({ 8: 30, 9: 40, 12: 30 }), screen: null },
      { date: '2026-12-02', commits: 1, coding: hourly({ 13: 30 }), screen: hourly({ 13: 60, 14: 60, 15: 60, 16: 60 }) },
    ]);
    expect(describeCoding(days[0]!)).toMatchObject({ slug: 'ngoding-2026-12-01', excerpt: 'Sekitar 1,7 jam, 3 commit.' });
    expect(describeCoding(days[1]!).excerpt).toBe('Sekitar 0,5 jam, 1 commit. Layar laptop menyala 4 jam.');
  });

  it('tidak menghitung persiapan yang jatuh di hari sebelumnya', () => {
    expect(codingDays([at(2, 0, 10)])).toEqual([{ date: '2026-12-02', commits: 1, coding: hourly({ 0: 10 }), screen: null }]);
  });

  it('membaca lama layar menyala, dan membaginya saat lewat tengah malam', () => {
    const offset = -new Date(2026, 11, 2).getTimezoneOffset();
    const zone = `${offset < 0 ? '-' : '+'}${String(Math.floor(Math.abs(offset) / 60)).padStart(2, '0')}${String(Math.abs(offset) % 60).padStart(2, '0')}`;
    const line = (time: string, state: string) => `2026-12-${time} ${zone} Notification        \tDisplay is turned ${state}`;
    const log = [line('01 20:00:00', 'on'), line('01 21:00:00', 'off'), line('02 10:00:00', 'on'), line('02 10:30:00', 'on'), line('02 12:00:00', 'off'), line('02 23:00:00', 'on'), line('03 01:00:00', 'off'), line('03 08:00:00', 'on')].join('\n');
    expect([...screenTime(log, new Date(2026, 11, 3, 9))]).toEqual([['2026-12-02', hourly({ 10: 60, 11: 60, 23: 60 })], ['2026-12-03', hourly({ 0: 60, 8: 60 })]]);
    expect(screenTime('').size).toBe(0);
  });
});
