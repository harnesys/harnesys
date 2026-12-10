import { describe, expect, test } from 'bun:test';
import {
  AGENT_ACTOR_ID,
  board,
  deps,
  execution,
  MemoryJournal,
  record,
  rule,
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
});
