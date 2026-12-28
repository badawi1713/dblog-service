/** Tanggal terakhir tiap zodiak, BB-HH. Capricorn juga dipakai untuk akhir Desember. */
const lastDays = [
  ['01-19', 'capricorn'], ['02-18', 'aquarius'], ['03-20', 'pisces'], ['04-19', 'aries'], ['05-20', 'taurus'], ['06-20', 'gemini'],
  ['07-22', 'cancer'], ['08-22', 'leo'], ['09-22', 'virgo'], ['10-22', 'libra'], ['11-21', 'scorpio'], ['12-21', 'sagittarius'],
] as const;
export type Zodiac = (typeof lastDays)[number][1];

export const zodiacOf = (birthDate: string): Zodiac => lastDays.find(([last]) => birthDate.slice(5) <= last)?.[1] ?? 'capricorn';
