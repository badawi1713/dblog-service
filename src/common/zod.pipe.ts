import type { PipeTransform } from '@nestjs/common';
import type { ZodType } from 'zod';
import { DetailedException } from './error.filter.js';

export class ZodPipe<T> implements PipeTransform<unknown, T> {
  constructor(private readonly schema: ZodType<T>) {}

  transform(value: unknown): T {
    const result = this.schema.safeParse(value ?? {});
    if (result.success) return result.data;
    const details: Record<string, string[]> = {};
    for (const issue of result.error.issues) {
      (details[issue.path.join('.') || '_'] ??= []).push(issue.message);
    }
    throw new DetailedException(422, details);
  }
}
