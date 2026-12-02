import { ThreadValidationException } from '../../domain/thread/thread.error.ts';
import { isForeignKeyViolation, isUniqueViolation } from '../persistence/db-constraint.ts';

export function mapThreadConstraintError(err: unknown): Error {
  const message = err instanceof Error ? err.message : String(err);
  const sqliteConstraint = message.includes('FOREIGN KEY') || message.includes('SQLITE_CONSTRAINT');
  if (sqliteConstraint || isUniqueViolation(err) || isForeignKeyViolation(err)) {
    return new ThreadValidationException('thread reference not found');
  }
  return err instanceof Error ? err : new Error(message);
}
