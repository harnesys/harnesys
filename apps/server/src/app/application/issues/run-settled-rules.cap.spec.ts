import { describe, expect, test } from 'bun:test';
import type { IssueExecution } from '../../domain/issue/issue-execution.ts';
import { MemoryIssueExecutionJournal } from './dispatch-issue-journal.fakes.ts';
import {
  harness,
  insertIssue,
  NOW,
  ORG,
  rulesFor,
  settledEvent,
} from './run-settled-rules.fixtures.ts';

function executionRow(parts: Partial<IssueExecution> & { id: string }): IssueExecution {
  return {
    orgId: ORG,
    issueId: 'issue-1',
    runId: 'run-1',
    agentId: 'agent-1',
    worktreeId: null,
    correlationId: 'issue:issue-1:doing:agent-1',
    leaseEpoch: 1,
    state: 'released',
    requestedStatus: 'doing',
    ruleId: null,
    profileId: null,
    createdAt: NOW,
    updatedAt: NOW,
    ...parts,
  };
}

function journalAtCap(): MemoryIssueExecutionJournal {
  return new MemoryIssueExecutionJournal([
    executionRow({ id: 'exec-1', outcome: 'completed', settledAt: NOW }),
    executionRow({ id: 'exec-2', outcome: 'failed', settledAt: NOW, runId: 'run-2' }),
  ]);
}

describe('RunSettledRulesUseCase run cap', () => {
  test('the rule redispatch action lifts the cap once: dispatch fires at cap', async () => {
    const h = harness(
      rulesFor({ type: 'run_settled', outcomes: ['completed'] }, [{ type: 'redispatch' }]),
      journalAtCap(),
      2,
    );
    await insertIssue(h, {
      assigneeAgentId: 'agent-1',
      assigneeActorId: 'actor-agent-1',
    });
    await h.useCase.handle(ORG, settledEvent());
    expect(h.fire.requests).toHaveLength(1);
    expect(h.executions.single()?.agentId).toBe('agent-1');
  });

  test('the rule redispatch action hits cap-blocked after its single grace run', async () => {
    const journalPastGrace = new MemoryIssueExecutionJournal([
      executionRow({ id: 'exec-1', outcome: 'completed', settledAt: NOW }),
      executionRow({ id: 'exec-2', outcome: 'failed', settledAt: NOW, runId: 'run-2' }),
      executionRow({ id: 'exec-3', outcome: 'completed', settledAt: NOW, runId: 'run-3' }),
    ]);
    const h = harness(
      rulesFor({ type: 'run_settled', outcomes: ['completed'] }, [{ type: 'redispatch' }]),
      journalPastGrace,
      2,
    );
    await insertIssue(h, {
      assigneeAgentId: 'agent-1',
      assigneeActorId: 'actor-agent-1',
    });
    await h.useCase.handle(ORG, settledEvent());
    expect(h.fire.requests).toHaveLength(0);
    expect(h.executions.single()).toBeNull();
    const stored = await h.issues.findById(ORG, 'issue-1');
    expect(stored?.blockedReason).toBe('run cap reached: 3 runs in doing');
    expect(stored?.fireTrail.at(-1)?.outcome).toBe('suppressed');
    expect(stored?.fireTrail.at(-1)?.reasonCode).toBe('cap-reached');
  });

  test('the rule assign action does not lift the cap: dispatch is cap-blocked', async () => {
    const h = harness(
      rulesFor({ type: 'run_settled', outcomes: ['completed'] }, [
        { type: 'assign', target: { kind: 'actor', actorId: 'actor-agent-1' } },
      ]),
      journalAtCap(),
      2,
    );
    await insertIssue(h, { assigneeAgentId: null, assigneeActorId: null });
    await h.useCase.handle(ORG, settledEvent());
    expect(h.fire.requests).toHaveLength(0);
    expect(h.executions.single()).toBeNull();
    expect((await h.issues.findById(ORG, 'issue-1'))?.assigneeActorId).toBe('actor-agent-1');
  });
});
