import { expect, it } from 'vitest';
import { isOwnOrigin } from './origin.guard.js';

const web = 'http://localhost:5173';

it('saat dev menerima website yang dibuka lewat alamat jaringan rumah', () => {
  const allowed = (origin?: string) => isOwnOrigin(origin, { WEB_ORIGIN: web, NODE_ENV: 'development' });
  for (const origin of [web, 'http://192.168.1.3:5173', 'http://10.0.0.7:5173', 'http://172.20.1.2:5173']) expect(allowed(origin), origin).toBe(true);
  for (const origin of [undefined, 'null', 'http://192.168.1.3:8080', 'https://192.168.1.3:5173', 'http://172.32.0.1:5173', 'http://8.8.8.8:5173', 'http://192.168.1.3.jahat.test:5173', 'http://jahat.test:5173']) expect(allowed(origin), String(origin)).toBe(false);
});

it('di production hanya domain websitenya sendiri', () => {
  const allowed = (origin: string) => isOwnOrigin(origin, { WEB_ORIGIN: 'https://contoh.test', NODE_ENV: 'production' });
  expect(allowed('https://contoh.test')).toBe(true);
  expect(allowed('https://192.168.1.3')).toBe(false);
});
