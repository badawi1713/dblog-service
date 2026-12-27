const HOUR = 3600;
/** Jeda lebih dari satu jam dianggap berhenti ngoding. */
const BREAK = HOUR;
/** Pekerjaan sebelum commit pertama di tiap sesi. */
const WARM_UP = HOUR / 2;

/** Menit di tiap jam, dari jam 00 sampai 23. */
export type Hourly = number[];
export interface CodingDay { date: string; commits: number; coding: Hourly; screen: Hourly | null }

const pad = (n: number) => String(n).padStart(2, '0');
const dayOf = (date: Date) => `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
export const totalHours = (hourly: Hourly) => hourly.reduce((sum, minutes) => sum + minutes, 0) / 60;
const rounded = (seconds: number[]) => seconds.map((value) => Math.round(value / 60));

/** Membagi satu rentang waktu (detik epoch) ke jam-jam yang dilewatinya. */
function spread(days: Map<string, number[]>, start: number, end: number) {
  for (let from = start; from < end;) {
    const date = new Date(from * 1000);
    const nextHour = new Date(date.getFullYear(), date.getMonth(), date.getDate(), date.getHours() + 1).getTime() / 1000;
    const until = Math.min(nextHour, end);
    const key = dayOf(date);
    if (!days.has(key)) days.set(key, Array.from({ length: 24 }, () => 0));
    days.get(key)![date.getHours()]! += until - from;
    from = until;
  }
}

/** Perkiraan waktu ngoding per hari dari waktu commit (detik epoch). Waktu yang sama persis adalah salinan hasil rebase, jadi dihitung sekali. */
export function codingDays(times: number[], screen: Map<string, Hourly> = new Map()): CodingDay[] {
  const days = new Map<string, number[]>();
  for (const time of [...new Set(times)].toSorted((a, b) => a - b)) {
    const date = dayOf(new Date(time * 1000));
    days.set(date, [...(days.get(date) ?? []), time]);
  }
  return [...days].map(([date, list]) => {
    const midnight = new Date(`${date}T00:00:00`).getTime() / 1000;
    const spent = new Map([[date, Array.from({ length: 24 }, () => 0)]]);
    list.forEach((time, i) => {
      const gap = i === 0 ? Infinity : time - list[i - 1]!;
      spread(spent, Math.max(midnight, time - (gap > BREAK ? WARM_UP : gap)), time);
    });
    return { date, commits: list.length, coding: rounded(spent.get(date)!), screen: screen.get(date) ?? null };
  });
}

/** Lama layar menyala per jam dari `pmset -g log`. Hari pertama dilewati, karena catatannya mulai di tengah hari. */
export function screenTime(log: string, now = new Date()): Map<string, Hourly> {
  const events = [...log.matchAll(/^(\d{4}-\d\d-\d\d) (\d\d:\d\d:\d\d) ([+-]\d\d)(\d\d) .*Display is turned (on|off)/gm)]
    .map(([, date, time, hour, minute, state]) => ({ at: new Date(`${date}T${time}${hour}:${minute}`), on: state === 'on' }));
  const total = new Map<string, number[]>();
  let since: Date | null = null;
  for (const { at, on } of [...events, { at: now, on: false }]) {
    if (on) since ??= at;
    else {
      if (since) spread(total, since.getTime() / 1000, at.getTime() / 1000);
      since = null;
    }
  }
  if (events[0]) total.delete(dayOf(events[0].at));
  return new Map([...total].map(([date, seconds]) => [date, rounded(seconds)]));
}

const hours = (hourly: Hourly) => `${totalHours(hourly).toLocaleString('id-ID', { maximumFractionDigits: 1 })} jam`;

export function describeCoding({ date, commits, coding, screen }: CodingDay) {
  return {
    slug: `ngoding-${date}`,
    title: 'Ngoding',
    excerpt: `Sekitar ${hours(coding)}, ${commits} commit.${screen === null ? '' : ` Layar laptop menyala ${hours(screen)}.`}`,
    body: 'Jamnya perkiraan dari jarak antar commit, jadi bisa meleset.',
  };
}
