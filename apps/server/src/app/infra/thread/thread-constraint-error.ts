import {
  ThreadConflictException,
  ThreadValidationException,
} from '../../domain/thread/thread.error.ts';
import {
  isConstraintViolation,
  isForeignKeyViolation,
  isUniqueViolation,
} from '../persistence/db-constraint.ts';

export function mapThreadConstraintError(err: unknown): Error {
  if (isUniqueViolation(err)) {
    return new ThreadConflictException('thread already exists');
  }
  if (isForeignKeyViolation(err) || isConstraintViolation(err)) {
    return new ThreadValidationException('thread reference not found');
  }
  return err instanceof Error ? err : new Error(String(err));
}
