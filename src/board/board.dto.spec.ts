import { cleanText, noteSchema, reviewSchema } from './board.dto.js';

const note = (body: string, rest: object = {}) => noteSchema.safeParse({ body, color: 'kuning', ...rest });

describe('isi papan', () => {
  it('membuang karakter penyamar dan merapikan baris kosong', () => {
    expect(cleanText('  ha\u202elo\u200b\u0007\r\n\n\n\nya ')).toBe('halo\n\nya');
    expect(cleanText(`a${'\u0301'.repeat(50)}`).length).toBeLessThan(8);
    expect(cleanText('👨‍👩‍👧 🇮🇩 1️⃣')).toBe('👨‍👩‍👧 🇮🇩 1️⃣');
  });

  it.each(['https://contoh.test', 'cek www.contoh', 'buka bit.ly/x', 'HADIAH.COM', 'ht\u200btps://x'])('menolak link "%s"', (text) => {
    expect(note(text).success).toBe(false);
    expect(note('halo', { name: text }).success).toBe(false);
  });

  it.each(['Halo, salam kenal!', 'Jam 19.30 ya', 'Keren... lanjutkan', 'Rp10.000 aja', 'a'.repeat(255)])('menerima "%s"', (text) => {
    expect(note(text).success).toBe(true);
  });

  it('menolak isi kosong, lebih dari 255 karakter, warna asing, dan isian jebakan', () => {
    for (const bad of [note(' \u200b '), note('a'.repeat(256)), note('a', { color: 'red' }), note('a', { website: 'x' }), note('a', { status: 'tampil' })]) expect(bad.success).toBe(false);
  });

  it('emoji dihitung satu karakter, seperti di database', () => {
    expect(note('😀'.repeat(255)).success).toBe(true);
    expect(note('😀'.repeat(256)).success).toBe(false);
  });

  it('format tulisan diterima sebagai daftar atau JSON, dan harus pas dengan isinya', () => {
    const styled = (styles: unknown) => note('halo dunia', { styles });
    expect(styled([[0, 4, 'b'], [2, 10, 'i']]).data?.styles).toEqual([[0, 4, 'b'], [2, 10, 'i']]);
    expect(styled('[[0,4,"s"]]').data?.styles).toEqual([[0, 4, 's']]);
    expect(note('halo').data?.styles).toEqual([]);
    for (const bad of [[[0, 11, 'b']], [[4, 4, 'b']], [[-1, 2, 'b']], [[0, 1.5, 'b']], [[0, 4, 'script']], [[0, 4, 'b', 'x']], '<b>', { 0: 1 }, Array(301).fill([0, 1, 'b'])]) expect(styled(bad).success).toBe(false);
  });

  it('balasannya teks atau emoji, maksimal 15 karakter yang terlihat', () => {
    const reply = (value: string) => reviewSchema.safeParse({ status: 'tampil', reply: value, updated_at: '2026-12-27T00:00:00.000Z' }).success;
    expect(['', '👍', 'Makasih ya! 🙏🏽', 'a'.repeat(15), '👨‍👩‍👧'.repeat(15)].every(reply)).toBe(true);
    expect(['a'.repeat(16), '👍'.repeat(16), 'x'.repeat(301)].some(reply)).toBe(false);
  });
});
