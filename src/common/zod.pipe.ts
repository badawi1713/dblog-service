import type { PipeTransform } from '@nestjs/common';
import type { ZodType } from 'zod';
import { DetailedException } from './error.filter.js';

function hasNul(value: unknown): boolean {
  if (typeof value === 'string') return value.includes('\0');
  return typeof value === 'object' && value !== null && Object.values(value).some(hasNul);
}

export class ZodPipe<T> implements PipeTransform<unknown, T> {
  constructor(private readonly schema: ZodType<T>) {}

  transform(value: unknown): T {
    // PostgreSQL menolak karakter NUL di kolom teks. Ditolak di sini supaya hasilnya 422, bukan 500.
    if (hasNul(value)) throw new DetailedException(422, { _: ['Isian memuat karakter yang tidak sah.'] });
    const result = this.schema.safeParse(value ?? {});
    if (result.success) return result.data;
    const details: Record<string, string[]> = {};
    for (const issue of result.error.issues) {
      (details[issue.path.join('.') || '_'] ??= []).push(issue.message);
    }
    throw new DetailedException(422, details);
  }
}
