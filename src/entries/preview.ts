/** Cukup untuk pratinjau, tanpa mengambil seluruh isi catatan panjang dari database. */
export const PREVIEW_SOURCE = 1500;
const MAX = 220;

/** Markdown menjadi teks biasa. Hanya untuk pratinjau: hasilnya tetap ditampilkan sebagai teks, bukan HTML. */
const plain = (markdown: string) => markdown
  .replace(/^(```|~~~)[\s\S]*?(^\1|$(?![\s\S]))/gm, ' ')
  // Gambar atau link di ujung bisa terpotong di tengah alamatnya.
  .replace(/!?\[[^\]\n]*\]\([^)\n]*$/, ' ')
  .replace(/!\[[^\]]*\]\([^)]*\)/g, ' ')
  .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
  .replace(/^\s*(#{1,6}\s+|>\s?|[-*+]\s+(\[[ x]\]\s+)?|\d+[.)]\s+|([-*_]\s*){3,}$|\|?[\s:|-]+\|[\s:|-]*$)/gm, '')
  // Kode dan tanda yang di-escape dilewati lebih dulu. Aturan stabilonya harus sama dengan HIGHLIGHT di frontend/src/lib/markdown.ts.
  .replace(/(?<!`)(`+)(?!`)[^\n]*?(?<!`)\1(?!`)|\\[^\w\s]|==(?:\{(?:kuning|hijau|biru|pink)\})?(?=[^\s=])((?:(?!==)[^\n])*[^\s=])==(?!=)/g, (match: string, _ticks: string | undefined, marked: string | undefined) => marked ?? match)
  .replace(/\*\*|__|~~|`|\*(?=\S)|(?<=\S)\*|(?<!\w)_|_(?!\w)/g, '')
  .replace(/\|/g, ' ')
  .replace(/\\([^\w\s])/g, '$1')
  .replace(/\s+/g, ' ').trim();

function shorten(text: string) {
  if (text.length <= MAX) return text;
  // Kata terakhir dibuang karena bisa terpotong, begitu juga emoji yang tinggal separuh.
  return `${text.slice(0, MAX).replace(/\s+\S*$/, '').replace(/[,.;:\uD800-\uDBFF]$/, '')}…`;
}

/**
 * Potongan isi untuk daftar catatan. Isi berupa daftar bernama, seperti latihan gym, diringkas menjadi nama-namanya.
 * Kalau cuplikannya sudah diisi, isi biasa tidak diulang di bawahnya.
 */
export function previewOf(excerpt: string, body: string): string {
  const items = body.match(/^[-*] .+$/gm) ?? [];
  const names = items.map((item) => /^[-*] \*\*(.+?):?\*\*/.exec(item)?.[1]).filter((name) => name !== undefined);
  if (names.length > 0 && names.length === items.length) return shorten(plain(names.join(', ')));
  return excerpt ? '' : shorten(plain(body));
}
