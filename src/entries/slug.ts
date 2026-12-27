const MAX_LENGTH = 80;

/** Judul tanpa huruf Latin, misalnya hanya emoji, memakai slug cadangan "catatan". */
export function slugify(title: string): string {
  const slug = title
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .slice(0, MAX_LENGTH)
    .replace(/^-+|-+$/g, '');
  return slug || 'catatan';
}

/** Slug bebas berikutnya: "leg-day", lalu "leg-day-2", "leg-day-3", dan seterusnya. */
export function nextFreeSlug(base: string, taken: ReadonlySet<string>): string {
  if (!taken.has(base)) return base;
  let n = 2;
  while (taken.has(`${base}-${n}`)) n += 1;
  return `${base}-${n}`;
}
