import { describe, expect, test } from 'bun:test';
import type { BoardRuleRecord } from '../../domain/issue/board.ts';
import type { IssueExecution } from '../../domain/issue/issue-execution.ts';
import { MemoryIssueExecutionJournal } from './dispatch-issue-journal.fakes.ts';
import { buildHarness, moveBody, NOW, ORG_ID, openIssues } from './update-issue-status.fixtures.ts';

function terminalRun(parts: Partial<IssueExecution> & { id: string }): IssueExecution {
  return {
    orgId: ORG_ID,
    issueId: 'issue-1',
    runId: 'run-1',
    agentId: 'agent-1',
    worktreeId: null,
    correlationId: 'issue:issue-1:in_progress:agent-1',
    leaseEpoch: 1,
    state: 'released',
    requestedStatus: 'in_progress',
    ruleId: null,
    profileId: null,
    outcome: 'completed',
    stopReason: null,
    settledAt: NOW,
    createdAt: NOW,
    updatedAt: NOW,
    ...parts,
  };
}

function attemptsRule(): BoardRuleRecord {
  return {
    id: 'rule-attempts',
    trigger: { type: 'status_entered', statusKey: 'in_progress' },
    conditions: [{ type: 'attempts', scope: 'status', op: 'gte', value: 1 }],
    guards: [],
    actions: [{ type: 'assign', target: { kind: 'actor', actorId: 'actor-agent-1' } }],
    position: 0,
    enabled: true,
    createdByUserId: null,
    createdByActorId: null,
    createdAt: NOW,
  };
}

describe('UpdateIssueStatusUseCase attempts and run cap', () => {
  test('attempts status reads the entered status: first entry stays unmatched, second entry fires', async () => {
    const firstEntry = await buildHarness({
      issues: openIssues(),
      dependencies: [],
      rules: [attemptsRule()],
    });
    const first = await firstEntry.useCase.execute({
      orgId: ORG_ID,
      issueId: 'issue-1',
      body: moveBody({}),
    });
    expect(first.ruleTrace.matchedRuleIds).toEqual([]);
    expect(firstEntry.fire.requests).toHaveLength(0);

    const secondEntry = await buildHarness({
      issues: openIssues(),
      dependencies: [],
      rules: [attemptsRule()],
      journal: new MemoryIssueExecutionJournal([terminalRun({ id: 'exec-1' })]),
    });
    const second = await secondEntry.useCase.execute({
      orgId: ORG_ID,
      issueId: 'issue-1',
      body: moveBody({}),
    });
    expect(second.ruleTrace.matchedRuleIds).toEqual(['rule-attempts']);
    expect(secondEntry.fire.requests).toHaveLength(1);
    expect(secondEntry.fire.requests[0]?.agentId).toBe('agent-1');
  });
});
