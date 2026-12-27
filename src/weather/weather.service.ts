import { Injectable, Logger } from '@nestjs/common';
import { z } from 'zod';

export type WeatherKind = 'cerah' | 'cerah-berawan' | 'berawan' | 'kabut' | 'gerimis' | 'hujan' | 'petir' | 'badai-angin';
export interface Weather { place: string; kind: WeatherKind; is_day: boolean; temperature: number; humidity: number; sunrise: string; sunset: string; observed_at: string }

/** Pusat kecamatan, bukan alamat siapa pun. */
const PLACE = { name: 'Sukodono, Sidoarjo', latitude: -7.3981, longitude: 112.6737 };
const URL = `https://api.open-meteo.com/v1/forecast?latitude=${PLACE.latitude}&longitude=${PLACE.longitude}&current=temperature_2m,relative_humidity_2m,weather_code,is_day,wind_speed_10m&daily=sunrise,sunset&forecast_days=1&timezone=Asia%2FJakarta`;
const MINUTE = 60_000;
const FRESH = 15 * MINUTE;
const RETRY = MINUTE;
/** Lebih tua dari ini sudah bukan cuaca sekarang, jadi tidak ditampilkan. */
const EXPIRED = 120 * MINUTE;

const moment = z.string().regex(/^\d{4}-\d\d-\d\dT\d\d:\d\d$/);
const clock = (value: string) => value.slice(11);
const responseSchema = z.object({
  current: z.object({
    time: moment,
    temperature_2m: z.number(),
    relative_humidity_2m: z.number(),
    weather_code: z.number().int(),
    is_day: z.number(),
    wind_speed_10m: z.number(),
  }),
  daily: z.object({ sunrise: z.tuple([moment]), sunset: z.tuple([moment]) }),
});

/** Skala Beaufort 8, dalam km/jam. */
const GALE = 62;

/** Kode cuaca WMO yang dipakai Open-Meteo. Kode itu tidak memuat angin, jadi anginnya dilihat terpisah. */
export function weatherKind(code: number, wind = 0): WeatherKind {
  if (wind >= GALE) return 'badai-angin';
  if (code <= 1) return 'cerah';
  if (code === 2) return 'cerah-berawan';
  if (code === 45 || code === 48) return 'kabut';
  if (code >= 51 && code <= 57) return 'gerimis';
  if ((code >= 61 && code <= 67) || (code >= 80 && code <= 82)) return 'hujan';
  if (code >= 95) return 'petir';
  return 'berawan';
}

@Injectable()
export class WeatherService {
  private readonly logger = new Logger(WeatherService.name);
  private saved: { weather: Weather; at: number } | null = null;
  private nextTry = 0;
  private pending: Promise<void> | null = null;

  /** Pengunjung yang datang bersamaan berbagi satu permintaan. Hasilnya null kalau cuacanya tidak bisa diambil. */
  async current(): Promise<Weather | null> {
    if (Date.now() >= this.nextTry) await (this.pending ??= this.refresh().finally(() => { this.pending = null; }));
    return this.saved && Date.now() - this.saved.at < EXPIRED ? this.saved.weather : null;
  }

  private async refresh() {
    try {
      const res = await fetch(URL, { signal: AbortSignal.timeout(2500), redirect: 'error' });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const { current, daily } = responseSchema.parse(await res.json());
      this.saved = {
        at: Date.now(),
        weather: {
          place: PLACE.name, kind: weatherKind(current.weather_code, current.wind_speed_10m), is_day: current.is_day === 1,
          temperature: Math.round(current.temperature_2m), humidity: Math.round(current.relative_humidity_2m), sunrise: clock(daily.sunrise[0]), sunset: clock(daily.sunset[0]), observed_at: clock(current.time),
        },
      };
      this.nextTry = Date.now() + FRESH;
    } catch (error) {
      this.nextTry = Date.now() + RETRY;
      this.logger.warn(`Cuaca tidak bisa diambil: ${error instanceof Error ? error.name : 'galat'}`);
    }
  }
}
