import { ThreadValidationException } from '../../domain/thread/thread.error.ts';

export function mapThreadConstraintError(err: unknown): Error {
  const message = err instanceof Error ? err.message : String(err);
  const code = (err as { code?: unknown }).code;
  const postgresConstraint = typeof code === 'string' && code.startsWith('23');
  if (
    postgresConstraint ||
    message.includes('FOREIGN KEY') ||
    message.includes('SQLITE_CONSTRAINT')
  ) {
    return new ThreadValidationException('thread reference not found');
  }
  return err instanceof Error ? err : new Error(message);
}
