import { changesOf } from './audit.service.js';

describe('changesOf', () => {
  it('hanya memuat isian yang berubah, dan meringkas teks panjang', () => {
    expect(changesOf({ a: 1, tags: ['x'], body: 'a'.repeat(300), body_md: 'lama' }, { a: 1, tags: ['x', 'y'], body: 'pendek', body_md: 'rahasia' }))
      .toEqual({ old: { tags: ['x'], body: { length: 300 }, body_md: { length: 4 } }, new: { tags: ['x', 'y'], body: 'pendek', body_md: { length: 7 } } });
  });

  it('tidak pernah membocorkan isian rahasia', () => {
    const result = changesOf({ rahasia: 'lama' }, { rahasia: 'baru' }, ['rahasia']);
    expect(result).toEqual({ old: { rahasia: null }, new: { rahasia: null } });
  });
});
