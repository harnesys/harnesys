import { ThreadValidationException } from '../../domain/thread/thread.error.ts';
import { isConstraintViolation } from '../persistence/db-constraint.ts';

export function mapThreadConstraintError(err: unknown): Error {
  if (isConstraintViolation(err)) {
    return new ThreadValidationException('thread reference not found');
  }
  return err instanceof Error ? err : new Error(String(err));
}
