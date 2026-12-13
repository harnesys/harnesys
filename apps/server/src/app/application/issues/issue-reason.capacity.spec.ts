import { describe, expect, test } from 'bun:test';
import {
  ANCHOR,
  deps,
  execution,
  MemoryJournal,
  record,
  STATUS_IN_PROGRESS,
} from './issue-reason.fakes.ts';
import { buildIssueReason, type IssueReasonFacts } from './issue-reason.ts';

function facts(parts: Partial<IssueReasonFacts> = {}): IssueReasonFacts {
  return {
    orgId: 'org-1',
    issue: record(),
    board: null,
    activeExecution: null,
    attempts: { status: 0, assignee: 0, byRule: {} },
    dependencies: [],
    lastSettled: null,
    isDependencyClosed: async () => true,
    ...parts,
  };
}

const CAPACITY_REASON = 'queued: 1 of 1 runs busy in organization Acme, position 1';

describe('buildIssueReason capacity', () => {
  test('a capacity-queued run reports capacity, not running', async () => {
    const active = execution({ state: 'active', runId: 'run-queued' });
    const result = await buildIssueReason(
      deps(new MemoryJournal([active], 0)),
      facts({
        issue: record({
          fireTrail: [
            {
              agentId: 'agent-1',
              statusKey: STATUS_IN_PROGRESS,
              runId: 'run-queued',
              reason: 'rule',
              outcome: 'queued',
              reasonCode: 'capacity',
              error: CAPACITY_REASON,
              at: ANCHOR,
            },
          ],
        }),
        activeExecution: active,
      }),
    );
    expect(result).toEqual({ code: 'capacity', detail: CAPACITY_REASON });
  });

  test('a queued entry without the capacity reason code is not a capacity block', async () => {
    const active = execution({ state: 'active', runId: 'run-queued' });
    const result = await buildIssueReason(
      deps(new MemoryJournal([active], 0)),
      facts({
        issue: record({
          fireTrail: [
            {
              agentId: 'agent-1',
              statusKey: STATUS_IN_PROGRESS,
              runId: 'run-queued',
              reason: 'rule',
              outcome: 'queued',
              at: ANCHOR,
            },
          ],
        }),
        activeExecution: active,
      }),
    );
    expect(result).toEqual({ code: 'running' });
  });

  test('a started run reports running again once the fired entry lands', async () => {
    const active = execution({ state: 'active', runId: 'run-queued' });
    const result = await buildIssueReason(
      deps(new MemoryJournal([active], 0)),
      facts({
        issue: record({
          fireTrail: [
            {
              agentId: 'agent-1',
              statusKey: STATUS_IN_PROGRESS,
              runId: 'run-queued',
              reason: 'rule',
              outcome: 'fired',
              at: ANCHOR,
            },
          ],
        }),
        activeExecution: active,
      }),
    );
    expect(result?.code).toBe('running');
  });
});
