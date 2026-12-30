import { previewOf } from './preview.js';

describe('previewOf', () => {
  it('memakai isi catatan sebagai teks biasa kalau cuplikannya kosong', () => {
    expect(previewOf('', '## Pagi\n\nLari **5 km** ke [taman](https://a.id), _capek_ tapi snake_case.\n\n![foto](/api/v1/media/1)\n\n- [x] mandi\n> kata orang')).toBe('Pagi Lari 5 km ke taman, capek tapi snake_case. mandi kata orang');
    expect(previewOf('', '')).toBe('');
  });

  it('membuang tanda stabilo, tapi tidak menyentuh == biasa', () => {
    expect(previewOf('', 'Ini =={pink}sangat **penting**== dan ==ini== juga, a == b')).toBe('Ini sangat penting dan ini juga, a == b');
  });

  it('meringkas daftar latihan menjadi nama-namanya, walau cuplikannya ada', () => {
    expect(previewOf('2 latihan', '## Latihan\n\n- **Leg Press (Machine):** 3 set\n- **Goblet Squat:** 3 set, 15 kg')).toBe('Leg Press (Machine), Goblet Squat');
  });

  it('tidak mengulang isi biasa di bawah cuplikan', () => {
    expect(previewOf('Sekitar 2 jam.', 'Jamnya perkiraan.')).toBe('');
  });

  it('memotong di batas kata, tanpa sisa gambar yang terpotong', () => {
    const long = previewOf('', 'kata '.repeat(100));
    expect(long.length).toBeLessThanOrEqual(221);
    expect(long).toMatch(/kata…$/);
    expect(previewOf('', 'Halo\n\n![foto](/api/v1/med')).toBe('Halo');
    expect(previewOf('', 'Kode:\n\n```js\nconst a = 1;\n```\n\nSelesai')).toBe('Kode: Selesai');
  });
});
