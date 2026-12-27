import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { weatherKind, WeatherService } from './weather.service.js';

const answer = () => Response.json({ current: { time: '2026-12-27T14:45', temperature_2m: 28.4, relative_humidity_2m: 82, weather_code: 53, is_day: 1, wind_speed_10m: 9.4 }, daily: { sunrise: ['2026-12-27T05:09'], sunset: ['2026-12-27T17:44'] } });

describe('cuaca', () => {
  const fetcher = vi.fn<typeof fetch>();
  beforeEach(() => { vi.useFakeTimers(); vi.stubGlobal('fetch', fetcher.mockReset()); });
  afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

  it('mengambil sekali untuk banyak pengunjung, lalu menyegarkannya setelah 15 menit', async () => {
    fetcher.mockImplementation(async () => answer());
    const service = new WeatherService();
    const [first] = await Promise.all([service.current(), service.current()]);
    expect(first).toEqual({ place: 'Sukodono, Sidoarjo', kind: 'gerimis', is_day: true, temperature: 28, humidity: 82, sunrise: '05:09', sunset: '17:44', observed_at: '14:45' });
    vi.advanceTimersByTime(14 * 60_000);
    await service.current();
    expect(fetcher).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(60_000);
    await service.current();
    expect(fetcher).toHaveBeenCalledTimes(2);
  });

  it('memakai data terakhir saat sumbernya mati, tapi tidak lebih dari dua jam', async () => {
    fetcher.mockImplementationOnce(async () => answer()).mockRejectedValue(new TypeError('mati'));
    const service = new WeatherService();
    await service.current();
    vi.advanceTimersByTime(60 * 60_000);
    expect(await service.current()).toMatchObject({ kind: 'gerimis' });
    vi.advanceTimersByTime(60 * 60_000);
    expect(await service.current()).toBeNull();
  });

  it('menolak jawaban yang bentuknya berubah', async () => {
    fetcher.mockImplementation(async () => Response.json({ current: { temperature_2m: 'panas' } }));
    expect(await new WeatherService().current()).toBeNull();
  });

  it('menerjemahkan kode WMO', () => {
    expect([0, 2, 3, 45, 55, 65, 81, 95].map((code) => weatherKind(code))).toEqual(['cerah', 'cerah-berawan', 'berawan', 'kabut', 'gerimis', 'hujan', 'hujan', 'petir']);
    expect([weatherKind(61, 61.9), weatherKind(61, 62)]).toEqual(['hujan', 'badai-angin']);
  });
});
