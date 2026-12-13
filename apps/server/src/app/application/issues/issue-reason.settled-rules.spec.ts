import { describe, expect, test } from 'bun:test';
import {
  AGENT_ACTOR_ID,
  board,
  deps,
  execution,
  MemoryJournal,
  record,
  rule,
  STATUS_IN_PROGRESS,
} from './issue-reason.fakes.ts';
import { buildIssueReason, type IssueReasonFacts } from './issue-reason.ts';

function facts(parts: Partial<IssueReasonFacts> = {}): IssueReasonFacts {
  return {
    orgId: 'org-1',
    issue: record(),
    board: board(),
    activeExecution: null,
    attempts: { status: 0, assignee: 0, byRule: {} },
    dependencies: [],
    lastSettled: null,
    isDependencyClosed: async (issueId: string) => issueId === 'closed',
    ...parts,
  };
}

describe('buildIssueReason settled-rule matching', () => {
  test('a run_settled rule whose conditions do not match is not ruleMatched: failed-no-rule', async () => {
    const onFailed = rule({
      trigger: { type: 'run_settled', outcomes: ['failed'] },
      actions: [{ type: 'assign', target: { kind: 'actor', actorId: AGENT_ACTOR_ID } }],
    });
    const conditioned = {
      ...onFailed,
      conditions: [{ type: 'has_label' as const, labelId: 'label-1' }],
    };
    const settled = execution({ outcome: 'failed' });
    const result = await buildIssueReason(
      deps(new MemoryJournal([settled], 0), new Set(['label-1'])),
      facts({
        board: board({ rules: [conditioned] }),
        lastSettled: settled,
      }),
    );
    expect(result).toEqual({
      code: 'failed-no-rule',
      detail: 'run failed and no rule matched the outcome',
    });
  });

  test('a verdict edge does not match a run with another verdict', async () => {
    const verdictRule = rule({
      trigger: { type: 'run_settled', outcomes: ['failed'], verdicts: ['approved'] },
      actions: [{ type: 'assign', target: { kind: 'actor', actorId: AGENT_ACTOR_ID } }],
    });
    const settled = execution({ outcome: 'failed', verdict: 'rejected' });
    const result = await buildIssueReason(
      deps(new MemoryJournal([settled], 0)),
      facts({
        board: board({ rules: [verdictRule] }),
        lastSettled: settled,
      }),
    );
    expect(result).toEqual({
      code: 'failed-no-rule',
      detail: 'run failed and no rule matched the outcome',
    });
  });

  test('a verdict edge matches the settled run verdict', async () => {
    const assignAgent = rule({
      trigger: { type: 'status_entered', statusKey: STATUS_IN_PROGRESS },
      actions: [{ type: 'assign', target: { kind: 'actor', actorId: AGENT_ACTOR_ID } }],
    });
    const verdictRule = rule({
      trigger: { type: 'run_settled', outcomes: ['failed'], verdicts: ['approved'] },
      actions: [{ type: 'assign', target: { kind: 'actor', actorId: AGENT_ACTOR_ID } }],
    });
    const settled = execution({ outcome: 'failed', verdict: 'approved' });
    const result = await buildIssueReason(
      deps(new MemoryJournal([settled], 0)),
      facts({
        board: board({ rules: [assignAgent, verdictRule] }),
        lastSettled: settled,
      }),
    );
    expect(result?.code).toBe('same-assignee');
  });

  test('a pinned rule in another column does not match the settled run', async () => {
    const pinned = rule({
      trigger: { type: 'run_settled', outcomes: ['failed'], statusKey: 'shipped' },
      actions: [{ type: 'assign', target: { kind: 'actor', actorId: AGENT_ACTOR_ID } }],
    });
    const settled = execution({ outcome: 'failed' });
    const result = await buildIssueReason(
      deps(new MemoryJournal([settled], 0)),
      facts({
        board: board({ rules: [pinned] }),
        lastSettled: settled,
      }),
    );
    expect(result).toEqual({
      code: 'failed-no-rule',
      detail: 'run failed and no rule matched the outcome',
    });
  });
});
