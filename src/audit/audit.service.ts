import { Inject, Injectable } from '@nestjs/common';
import type { Request } from 'express';
import { DB, type Database } from '../database/database.module.js';
import { auditLogs } from '../database/schema.js';

type Transaction = Parameters<Parameters<Database['transaction']>[0]>[0];
export type Executor = Database | Transaction;

export interface AuditContext {
  actorId: string | null;
  ip: string | null;
  userAgent: string | null;
  requestId: string | null;
}

export function auditContext(req: Request): AuditContext {
  return {
    actorId: req.user?.id ?? null,
    ip: req.ip ?? null,
    userAgent: req.get('user-agent')?.slice(0, 300) ?? null,
    requestId: req.requestId,
  };
}

const LONG_TEXT = 200;

/**
 * Isian yang berubah saja, dari dan menjadi apa. Isi tulisan (`*_md`) dan teks panjang cukup dicatat panjangnya, supaya tulisan pribadi tidak tersalin ke log.
 * Nilai isian di `secret` tidak pernah masuk log, hanya fakta bahwa isian itu berubah.
 */
export function changesOf(before: object, after: object, secret: string[] = []) {
  const [from, to] = [before, after] as Record<string, unknown>[];
  const keys = Object.keys(to!).filter((key) => JSON.stringify(from![key]) !== JSON.stringify(to![key]));
  const pick = (row: Record<string, unknown>) => Object.fromEntries(keys.map((key) => {
    const value = row[key];
    if (secret.includes(key)) return [key, null];
    return [key, typeof value === 'string' && (key.endsWith('_md') || value.length > LONG_TEXT) ? { length: value.length } : value];
  }));
  return { old: pick(from!), new: pick(to!) };
}

@Injectable()
export class AuditService {
  constructor(@Inject(DB) private readonly db: Database) {}

  /** Beri `tx` kalau perubahan datanya ada di dalam transaksi, supaya keduanya tersimpan atau batal bersama. */
  async record(
    ctx: AuditContext,
    action: string,
    target: { type: string; id: string | null },
    values: { old?: object; new?: object } = {},
    tx: Executor = this.db,
  ) {
    await tx.insert(auditLogs).values({
      ...ctx,
      action,
      auditableType: target.type,
      auditableId: target.id,
      oldValues: values.old,
      newValues: values.new,
    });
  }
}
