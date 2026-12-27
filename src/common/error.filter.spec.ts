import { DrizzleQueryError } from 'drizzle-orm';
import { describeError } from './error.filter.js';

describe('describeError', () => {
  it('tidak menulis isi catatan ke log saat query gagal', () => {
    const cause = Object.assign(new Error('nilai "rahasia" salah'), { severity: 'ERROR', code: '22021', detail: 'rahasia' });
    const text = describeError(new DrizzleQueryError('insert into entries values ($1)', ['rahasia'], cause));
    expect(text).toBe('Query gagal (22021): insert into entries values ($1)');
    expect(describeError(cause)).toBe('Galat PostgreSQL (22021)');
  });
});
