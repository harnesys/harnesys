import { ValidationException } from '@harnesys/brix';
import type { ActorCursor } from '../../domain/actor/actor.ts';

export function encodeActorCursor(cursor: ActorCursor): string {
  return Buffer.from(JSON.stringify(cursor), 'utf8').toString('base64url');
}

export function decodeActorCursor(raw: string): ActorCursor {
  let parsed: unknown;
  try {
    parsed = JSON.parse(Buffer.from(raw, 'base64url').toString('utf8'));
  } catch {
    throw new ValidationException('Invalid actor cursor');
  }
  if (!isActorCursor(parsed)) {
    throw new ValidationException('Invalid actor cursor');
  }
  return parsed;
}

function isActorCursor(value: unknown): value is ActorCursor {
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
