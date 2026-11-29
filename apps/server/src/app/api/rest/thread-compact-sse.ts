import { COMPACT_FAILED_FALLBACK } from '@harnesys/studio-shared';
import type { CompactThreadResult } from '../../domain/thread/local-executor.port.ts';
import { type SseEmitter, streamJobSse } from './sse-job.ts';

export function streamCompactSse(
  run: (emit: SseEmitter) => Promise<CompactThreadResult>,
): Response {
  return streamJobSse('compact.result', COMPACT_FAILED_FALLBACK, run);
}
