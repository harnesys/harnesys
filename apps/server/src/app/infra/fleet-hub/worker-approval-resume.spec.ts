import { expect, test } from 'bun:test';
import { PlacedRunSessions } from './placed-run-placements.ts';
import type { PlacedAskResume } from './work-executor.compose.ts';
import type { PlaceRunHandle } from './work-executor.ts';
import {
  deliverApprovalResume,
  type PlacedApprovalResumeCommand,
  placedResumeOfApproval,
} from './worker-approval-resume.ts';

const RUN_ID = '11111111-1111-4111-8111-111111111111';

function commandOf(
  decision: 'approve' | 'approve_once' | 'deny' | 'close',
  extra: { extend?: number; scope?: 'once' | 'run' | 'always'; note?: string } = {},
): PlacedApprovalResumeCommand {
  return {
    approvalId: 'approval-1',
    runId: RUN_ID,
    interruptId: 'interrupt-1',
    decision,
    ...extra,
  };
}

test('approval decisions map to placed resume payloads', () => {
  expect(placedResumeOfApproval(commandOf('approve', { extend: 25, scope: 'run' }))).toEqual({
    action: 'respond',
    askId: 'interrupt-1',
    payload: { approved: true, extend: 25, scope: 'run' },
  });
  expect(placedResumeOfApproval(commandOf('deny', { note: 'no' }))).toEqual({
    action: 'reject',
    askId: 'interrupt-1',
    note: 'no',
  });
  expect(placedResumeOfApproval(commandOf('close'))).toEqual({
    action: 'respond',
    askId: 'interrupt-1',
    payload: { approved: true, close: true },
  });
});

test('an active run resumes in place', async () => {
  const sessions = new PlacedRunSessions();
  const resumed: PlacedAskResume[] = [];
  const handle: PlaceRunHandle = {
    cancel: () => {},
    resumeAsk: (resume) => {
      resumed.push(resume);
      return Promise.resolve();
    },
  };
  sessions.add(RUN_ID, 'org-a', 1, handle, Promise.resolve());
  const rebuilt: PlacedAskResume[] = [];

  await deliverApprovalResume({
    sessions,
    command: commandOf('approve'),
    rebuild: (resume) => {
      rebuilt.push(resume);
      return Promise.resolve();
    },
  });

  expect(rebuilt).toEqual([]);
  expect(resumed).toHaveLength(1);
});

test('a missing active run rebuilds it with the mapped approval resume', async () => {
  const rebuilt: PlacedAskResume[] = [];

  await deliverApprovalResume({
    sessions: new PlacedRunSessions(),
    command: commandOf('deny', { note: 'no' }),
    rebuild: (resume) => {
      rebuilt.push(resume);
      return Promise.resolve();
    },
  });

  expect(rebuilt).toEqual([{ action: 'reject', askId: 'interrupt-1', note: 'no' }]);
});
