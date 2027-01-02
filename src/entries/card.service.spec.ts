import { cardText } from '../media/card.js';
import { pokemonIn } from './card.service.js';

describe('kartu pratinjau link', () => {
  it('membuang emoji, mematikan markup, dan memendekkan di batas kata', () => {
    expect(cardText('Ngopi ☕️ & <b>santai</b>\n👨‍👩‍👧', 80)).toBe('Ngopi &amp; &lt;b&gt;santai&lt;/b&gt;');
    expect(cardText('satu dua tiga empat', 12)).toBe('satu dua…');
    expect(cardText('Nomor 1 dan #2', 80)).toBe('Nomor 1 dan #2');
  });

  it('mengambil paling banyak enam Pokémon berbeda dari isi catatan', () => {
    const body = [778, 778, 478, 94, 99999, 979, 724, 25, 1].map((n) => `![x](/api/v1/pokedex/${n}/sprite)`).join('\n');
    expect(pokemonIn(body)).toEqual([778, 478, 94, 979, 724, 25]);
    expect(pokemonIn('Tidak ada gambar.')).toEqual([]);
  });
});
