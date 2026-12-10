import { PipeTransform } from '@nestjs/common';
import type { ZodType } from 'zod';
import { ApiError } from './errors';

export class ZodPipe<T> implements PipeTransform<unknown, T> {
  constructor(private readonly schema: ZodType<T>) {}

  transform(value: unknown): T {
    const result = this.schema.safeParse(value);
    if (result.success) return result.data;
    const issue = result.error.issues[0];
    const field = issue.path.join('.');
    throw new ApiError(400, 'validation_failed', field ? `${field}: ${issue.message}` : issue.message);
  }
}
