import { nextFreeSlug, slugify } from './slug.js';

describe('slugify', () => {
  it.each([
    ['Leg Day: Squat 100 kg!', 'leg-day-squat-100-kg'],
    ['Pokémon é', 'pokemon-e'],
    ['🔥🔥', 'catatan'],
    ['ポケモン', 'catatan'],
    ['--a--', 'a'],
  ])('%s menjadi %s', (title, slug) => expect(slugify(title)).toBe(slug));

  it('memotong judul panjang tanpa menyisakan tanda hubung', () => {
    const slug = slugify('kata '.repeat(60));
    expect(slug.length).toBeLessThanOrEqual(80);
    expect(slug).not.toMatch(/-$/);
  });
});

describe('nextFreeSlug', () => {
  it('mengisi nomor pertama yang kosong', () => {
    expect(nextFreeSlug('a', new Set())).toBe('a');
    expect(nextFreeSlug('a', new Set(['a', 'a-2', 'a-4']))).toBe('a-3');
  });
});
