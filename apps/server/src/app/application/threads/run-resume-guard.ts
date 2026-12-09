import { RUN_TERMINAL_STATUSES, type RunRecord } from 'harnesys';
import { RunConflictException } from '../../domain/thread/thread.error.ts';

export function assertRunResumable(rec: RunRecord, runId: string): void {
  if (RUN_TERMINAL_STATUSES.has(rec.status)) {
    throw new RunConflictException(`run is already ${rec.status}`, { runId });
  }
  if (rec.status !== 'needs_input' && rec.status !== 'waiting') {
    throw new RunConflictException(`run is ${rec.status}, not waiting for input`, { runId });
  }
}
