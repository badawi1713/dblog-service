import { expect, it } from 'vitest';
import { durationText, shelvesOf, type YearOfBook } from './shelf.service.js';

const row = (id: string, in_year: number, read: number, last_read_on: string): YearOfBook => ({ id, title: id, author: '', pages: 100, cover: null, in_year, read, minutes: 30, last_read_on, slug: `${id}-${in_year}` });

it('menyusun rak per tahun, dan buku selesai hanya sekali di tahun halamannya genap', () => {
  const [now, before] = shelvesOf([row('a', 2026, 60, '2026-12-30'), row('a', 2027, 40, '2027-01-02'), row('b', 2027, 10, '2027-01-05')]);
  expect(now).toMatchObject({ year: 2027, pages: 50, minutes: 60, finished: 1 });
  expect(now!.books.map(({ id, read, read_in_year, finished }) => [id, read, read_in_year, finished])).toEqual([['b', 10, 10, false], ['a', 100, 40, true]]);
  expect(before).toMatchObject({ year: 2026, pages: 60, finished: 0 });
  expect(shelvesOf([])).toEqual([]);
});

it('menulis lama membaca', () => {
  expect([45, 60, 135, 60_060].map(durationText)).toEqual(['45 menit', '1 jam', '2 jam 15 menit', '1.001 jam']);
});
