import { ValidationException } from '@harnesys/brix';
import type { ActorCursor } from '../domain/actor/actor.ts';
import type { NotificationCursor } from '../domain/notifications/notification.ts';

export type CreatedAtCursor = ActorCursor | NotificationCursor;

export function encodeCreatedAtCursor(cursor: CreatedAtCursor): string {
  return Buffer.from(
    JSON.stringify({ createdAt: cursor.createdAt, id: cursor.id }),
    'utf8',
  ).toString('base64url');
}

export function decodeCreatedAtCursor(raw: string, label: string): CreatedAtCursor {
  let parsed: unknown;
  try {
    parsed = JSON.parse(Buffer.from(raw, 'base64url').toString('utf8'));
  } catch {
    throw new ValidationException(`Invalid ${label} cursor`);
  }
  if (!isCreatedAtCursor(parsed)) {
    throw new ValidationException(`Invalid ${label} cursor`);
  }
  return parsed;
}

function isCreatedAtCursor(value: unknown): value is CreatedAtCursor {
  if (typeof value !== 'object' || value === null) {
    return false;
  }
  const record = value as Record<string, unknown>;
  return (
    typeof record.createdAt === 'string' &&
    record.createdAt.length > 0 &&
    typeof record.id === 'string' &&
    record.id.length > 0
  );
}
