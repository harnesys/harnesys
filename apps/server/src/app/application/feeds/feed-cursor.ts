import { Buffer } from 'node:buffer';
import { ValidationException } from '@harnesys/brix';
import type { FeedCursor } from '../../domain/feeds/feed.ts';

const BASE64URL = /^[A-Za-z0-9_-]+$/;

export function encodeFeedCursor(cursor: FeedCursor): string {
  return Buffer.from(
    JSON.stringify({ occurredAt: cursor.occurredAt, id: cursor.id }),
    'utf8',
  ).toString('base64url');
}

export function decodeFeedCursor(value: string): FeedCursor {
  if (!BASE64URL.test(value)) {
    throw new ValidationException('invalid feed cursor');
  }
  try {
    const parsed = JSON.parse(Buffer.from(value, 'base64url').toString('utf8')) as unknown;
    if (
      typeof parsed !== 'object' ||
      parsed === null ||
      typeof (parsed as { occurredAt?: unknown }).occurredAt !== 'string' ||
      typeof (parsed as { id?: unknown }).id !== 'string' ||
      (parsed as { occurredAt: string }).occurredAt.length === 0 ||
      (parsed as { id: string }).id.length === 0
    ) {
      throw new ValidationException('invalid feed cursor');
    }
    return {
      occurredAt: (parsed as { occurredAt: string }).occurredAt,
      id: (parsed as { id: string }).id,
    };
  } catch (error) {
    if (error instanceof ValidationException) {
      throw error;
    }
    throw new ValidationException('invalid feed cursor');
  }
}
