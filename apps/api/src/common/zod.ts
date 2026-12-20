import { BadRequestException } from '@nestjs/common';
import type { z } from 'zod';

/** Validate a request body against a zod schema, throwing a 400 with readable issues. */
export function parseBody<T extends z.ZodType>(schema: T, body: unknown): z.infer<T> {
  const result = schema.safeParse(body);
  if (!result.success) {
    const message = result.error.issues
      .map((issue) => (issue.path.length ? `${issue.path.join('.')}: ${issue.message}` : issue.message))
      .join('; ');
    throw new BadRequestException(message);
  }
  return result.data;
}
