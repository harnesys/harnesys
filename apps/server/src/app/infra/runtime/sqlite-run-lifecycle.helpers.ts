import type { PendingSessionEvent } from 'harnesys';
import { isUniqueViolation } from '../persistence/db-constraint.ts';
import { isThreadBusyError } from './run-append-context.ts';
import { clientEventIdOf } from './run-events-append.ts';

export function mergeNullableValue<T>(
  current: T | null,
  patchValue: T | null | undefined,
): T | null {
  if (patchValue === null) {
    return null;
  }
  if (patchValue === undefined) {
    return current;
  }
  return patchValue;
}

export function hasClientEventId(event: PendingSessionEvent): boolean {
  return clientEventIdOf(event) !== undefined;
}

export function retryableCreateError(error: unknown): boolean {
  return isThreadBusyError(error) || isUniqueViolation(error);
}
