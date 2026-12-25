import { withPollObservations } from '../../domain/poll-guard.ts';
import type { ProcessJobRecord, ProcessJobStatus } from '../../domain/process-job.ts';

export interface TerminalReadPollResult {
  sessionId: string;
  status: ProcessJobStatus | 'missing';
  nextSince?: number;
}

export function withTerminalReadPoll<T extends TerminalReadPollResult>(result: T): T {
  if (result.status !== 'running') {
    return result;
  }
  const state = `${result.status}:${result.nextSince ?? '-'}`;
  return withPollObservations(result, [
    {
      target: result.sessionId,
      state,
      message: `poll_loop_denied: terminal session ${result.sessionId} is still running and no new output arrived since the last read. Do not poll it — continue independent work or end your turn; the exit report wakes you.`,
    },
  ]);
}

export function withTerminalListPoll<T extends object>(
  result: T,
  records: readonly ProcessJobRecord[],
): T {
  if (!records.some((record) => record.status === 'running')) {
    return result;
  }
  return withPollObservations(result, [
    {
      target: 'terminal:list',
      state: records
        .map((record) => `${record.id}:${record.status}`)
        .sort()
        .join('|'),
      message:
        'poll_loop_denied: terminal session state was already checked and nothing changed. Do not poll background jobs — continue independent work or end your turn; each exit report wakes you.',
    },
  ]);
}
