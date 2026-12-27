const HOUR = 3600;
/** Jeda lebih dari satu jam dianggap berhenti ngoding. */
const BREAK = HOUR;
/** Pekerjaan sebelum commit pertama di tiap sesi. */
const WARM_UP = HOUR / 2;

export interface CodingDay { date: string; commits: number; hours: number; screenHours: number | null }

const pad = (n: number) => String(n).padStart(2, '0');
const dayOf = (date: Date) => `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;

/** Perkiraan jam ngoding per hari dari waktu commit (detik epoch). Waktu yang sama persis adalah salinan hasil rebase, jadi dihitung sekali. */
export function codingDays(times: number[], screen: Map<string, number> = new Map()): CodingDay[] {
  const days = new Map<string, number[]>();
  for (const time of [...new Set(times)].toSorted((a, b) => a - b)) {
    const date = dayOf(new Date(time * 1000));
    days.set(date, [...(days.get(date) ?? []), time]);
  }
  return [...days].map(([date, list]) => {
    const seconds = list.reduce((sum, time, i) => {
      const gap = i === 0 ? Infinity : time - list[i - 1]!;
      return sum + (gap > BREAK ? WARM_UP : gap);
    }, 0);
    return { date, commits: list.length, hours: seconds / HOUR, screenHours: screen.get(date) ?? null };
  });
}

/** Lama layar menyala per hari dari `pmset -g log`. Hari pertama dilewati, karena catatannya mulai di tengah hari. */
export function screenHours(log: string, now = new Date()): Map<string, number> {
  const events = [...log.matchAll(/^(\d{4}-\d\d-\d\d) (\d\d:\d\d:\d\d) ([+-]\d\d)(\d\d) .*Display is turned (on|off)/gm)]
    .map(([, date, time, hour, minute, state]) => ({ at: new Date(`${date}T${time}${hour}:${minute}`), on: state === 'on' }));
  const total = new Map<string, number>();
  let since: Date | null = null;
  for (const { at, on } of [...events, { at: now, on: false }]) {
    if (on) since ??= at;
    else {
      while (since && since < at) {
        const midnight = new Date(since.getFullYear(), since.getMonth(), since.getDate() + 1);
        const end = midnight < at ? midnight : at;
        total.set(dayOf(since), (total.get(dayOf(since)) ?? 0) + (end.getTime() - since.getTime()) / 3_600_000);
        since = end;
      }
      since = null;
    }
  }
  if (events[0]) total.delete(dayOf(events[0].at));
  return total;
}

const hours = (value: number) => `${value.toLocaleString('id-ID', { maximumFractionDigits: 1 })} jam`;

export function describeCoding({ date, commits, hours: coded, screenHours: screen }: CodingDay) {
  return {
    slug: `ngoding-${date}`,
    title: 'Ngoding',
    excerpt: `Sekitar ${hours(coded)}, ${commits} commit.${screen === null ? '' : ` Layar laptop menyala ${hours(screen)}.`}`,
    body: 'Jamnya perkiraan dari jarak antar commit, jadi bisa meleset.',
  };
}
