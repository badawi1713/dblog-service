import { type CanActivate, type ExecutionContext, ForbiddenException, Inject, Injectable } from '@nestjs/common';
import type { Request } from 'express';
import { ENV, type Env } from '../config/env.js';

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

/** Alamat jaringan rumah, supaya website dev bisa dicoba dari HP. Hanya angka IP, jadi nama domain tidak pernah lolos. */
const LAN = /^(10(\.\d{1,3}){3}|192\.168(\.\d{1,3}){2}|172\.(1[6-9]|2\d|3[01])(\.\d{1,3}){2})$/;

export function isOwnOrigin(origin: string | undefined, { WEB_ORIGIN, NODE_ENV }: Pick<Env, 'WEB_ORIGIN' | 'NODE_ENV'>): boolean {
  const own = new URL(WEB_ORIGIN);
  if (origin === own.origin) return true;
  if (!origin || NODE_ENV !== 'development' || !URL.canParse(origin)) return false;
  const { protocol, port, hostname } = new URL(origin);
  return protocol === own.protocol && port === own.port && LAN.test(hostname);
}

/** Perlindungan CSRF: browser selalu mengirim Origin pada permintaan yang mengubah data. */
@Injectable()
export class OriginGuard implements CanActivate {
  constructor(@Inject(ENV) private readonly env: Env) {}

  canActivate(context: ExecutionContext) {
    const req = context.switchToHttp().getRequest<Request>();
    if (SAFE_METHODS.has(req.method) || isOwnOrigin(req.get('origin'), this.env)) return true;
    throw new ForbiddenException();
  }
}
