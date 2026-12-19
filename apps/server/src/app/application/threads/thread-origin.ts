import type { ThreadOrigin } from '@harnesys/contracts';
import type { ThreadRecord } from '../../domain/thread/thread.ts';

export function originOf(thread: ThreadRecord): ThreadOrigin {
  const origin = thread.metadata.origin;
  if (origin === 'automation' || origin === 'eval') {
    return origin;
  }
  return 'user';
}

export function evalBenchIdOf(thread: ThreadRecord): string | undefined {
  return metadataStringOf(thread, 'evalBenchId');
}

export function evalBenchTitleOf(thread: ThreadRecord): string | undefined {
  return metadataStringOf(thread, 'evalBenchTitle');
}

function metadataStringOf(thread: ThreadRecord, key: string): string | undefined {
  const value = thread.metadata[key];
  return typeof value === 'string' && value.length > 0 ? value : undefined;
}
