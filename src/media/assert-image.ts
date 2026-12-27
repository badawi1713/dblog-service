import { and, eq, isNull } from 'drizzle-orm';
import type { Executor } from '../audit/audit.service.js';
import { DetailedException } from '../common/error.filter.js';
import { media } from '../database/schema.js';

export async function assertImage(id: string | null, field: string, tx: Executor) {
  if (!id) return;
  const rows = await tx.select({ id: media.id }).from(media).where(and(eq(media.id, id), isNull(media.deletedAt)));
  if (rows.length === 0) throw new DetailedException(422, { [field]: ['Gambarnya nggak ketemu.'] });
}
