import { z } from 'zod';

/** Hanya http dan https, jadi `javascript:` dan sejenisnya tidak pernah sampai ke href. */
export const webAddress = (max: number) => z.url({ protocol: /^https?$/, hostname: z.regexes.domain, error: 'Tulis alamat lengkap, misalnya https://contoh.com.' }).max(max, `Alamatnya maksimal ${max.toLocaleString('id-ID')} karakter.`);
