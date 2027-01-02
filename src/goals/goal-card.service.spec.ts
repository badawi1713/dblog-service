import { expect, it } from 'vitest';
import { savingLine } from './goal-card.service.js';

const goal = { price: 9_500_000, saved: 0, target_at: new Date('2027-11-01T12:00:00+07:00'), bought: false };

it('menulis saran menabung per hari dan per bulan', () => {
  expect(savingLine(goal, '2027-01-02')).toBe('Nabung Rp32.000/hari atau Rp941.000/bulan');
  expect(savingLine(goal, '2027-10-22')).toBe('Nabung Rp950.000/hari');
  for (const done of [{ bought: true }, { saved: 9_500_000 }]) expect(savingLine({ ...goal, ...done }, '2027-01-02')).toBe('');
  expect(savingLine(goal, '2027-11-01')).toBe('');
});
