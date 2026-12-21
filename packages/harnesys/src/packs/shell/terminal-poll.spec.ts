import { describe, expect, test } from 'bun:test';
import { pollObservationsOf } from '../../domain/poll-guard.ts';
import type { ProcessJobRecord, ProcessJobStatus } from '../../domain/process-job.ts';
import { withTerminalListPoll, withTerminalReadPoll } from './terminal-poll.ts';

function record(id: string, status: ProcessJobStatus): ProcessJobRecord {
  return {
    id,
    cwd: '/work',
    mode: 'pipes',
    title: id,
    command: 'sleep 10',
    status,
    exitCode: null,
    createdAt: '2026-01-01T00:00:00.000Z',
  };
}

describe('terminal poll observations', () => {
  test('running reads are poll-limited; exited reads are not', () => {
    const running = withTerminalReadPoll({ sessionId: 'job-1', status: 'running' });
    expect(pollObservationsOf(running)?.map((o) => o.target)).toEqual(['job-1']);
    const exited = withTerminalReadPoll({ sessionId: 'job-1', status: 'exited' });
    expect(pollObservationsOf(exited)).toBeUndefined();
  });

  test('listings carry a state signature only while a job is running', () => {
    const running = withTerminalListPoll({ sessions: [] }, [
      record('job-1', 'running'),
      record('job-2', 'exited'),
    ]);
    expect(pollObservationsOf(running)?.[0]?.state).toBe('job-1:running|job-2:exited');
    const settled = withTerminalListPoll({ sessions: [] }, [record('job-2', 'exited')]);
    expect(pollObservationsOf(settled)).toBeUndefined();
  });
});
