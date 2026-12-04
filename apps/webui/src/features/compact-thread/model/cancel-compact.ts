import { cancelRun } from '@/shared/api';
import { useCompactingStore } from './compacting.store';

/**
 * Cancels a manual compaction for real: stops the compact run server-side
 * (the engine aborts the summary pass and settles the request), then drops
 * the local result stream. Without the run id the stream abort alone still
 * withdraws a request the engine has not picked up yet.
 */
export function cancelCompact(threadId: string): void {
  const runId = useCompactingStore.getState().runOf(threadId);
  if (runId) {
    void cancelRun(threadId, runId).catch(() => {});
  }
  useCompactingStore.getState().abort(threadId);
}
