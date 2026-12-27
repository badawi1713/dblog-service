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
