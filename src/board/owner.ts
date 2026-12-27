import { createHash } from 'node:crypto';
import type { Request } from 'express';

export const OWNER_COOKIE = 'db_papan';
export const hashOwner = (token: string) => createHash('sha256').update(token).digest('hex');

/** Kunci acak ini satu-satunya bukti kepemilikan catatan, karena pengunjung tidak punya akun. */
export function ownerToken(req: Request): string | null {
  const value: unknown = req.cookies?.[OWNER_COOKIE];
  return typeof value === 'string' && /^[\w-]{43}$/.test(value) ? value : null;
}
