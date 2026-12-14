import { describe, expect, test } from 'bun:test';
import type { BoardRuleRecord } from '../../domain/issue/board.ts';
import type { IssueDependencyRecord } from '../../domain/issue/issue.ts';
import type { IssueDependencyRepositoryPort } from '../../domain/issue/issue-dependency-repository.port.ts';
import { MemoryDependencies } from './create-issue.use-case.fakes.ts';
import { issueRecord } from './dispatch-issue-execution.fakes.ts';
import { MemoryIssueExecutionJournal } from './dispatch-issue-journal.fakes.ts';
import { executionRow } from './issue-rule-fire.fixtures.ts';
import {
  harness,
  insertIssue,
  NOW,
  ORG,
  REVIEW_WORK_STATUSES,
  reviewRejectedRules,
  rulesFor,
  settledEvent,
} from './run-settled-rules.fixtures.ts';

function assignRules(): BoardRuleRecord[] {
  return rulesFor({ type: 'run_settled', outcomes: ['completed'] }, [
    { type: 'assign', target: { kind: 'actor', actorId: 'actor-agent-1' } },
  ]);
}

function labelRules(): BoardRuleRecord[] {
  return rulesFor({ type: 'run_settled', outcomes: ['completed'] }, [
    { type: 'add_label', labelId: 'label-frontend' },
  ]);
}

function redispatchRules(): BoardRuleRecord[] {
  return rulesFor({ type: 'run_settled', outcomes: ['completed'] }, [{ type: 'redispatch' }]);
}

function blockedDependencies(): IssueDependencyRepositoryPort {
  const listAll = async (): Promise<IssueDependencyRecord[]> => [
    { orgId: ORG, issueId: 'issue-1', dependsOnIssueId: 'issue-2', type: 'blocks', createdAt: NOW },
  ];
  return Object.assign(new MemoryDependencies(), { listAll });
}

describe('RunSettledRulesUseCase', () => {
  test('a completed run triggers an assign rule: different agent in a started column starts a run', async () => {
    const h = harness(assignRules());
    await insertIssue(h, { assigneeAgentId: null, assigneeActorId: null });
    await h.useCase.handle(ORG, settledEvent());
    expect(h.fire.requests).toHaveLength(1);
    expect(h.executions.single()?.agentId).toBe('agent-1');
  });

  test('assigning the same agent in a started column starts the next run immediately', async () => {
    const h = harness(assignRules());
    await insertIssue(h, { assigneeAgentId: 'agent-1', assigneeActorId: 'actor-agent-1' });
    await h.useCase.handle(ORG, settledEvent());
    expect(h.fire.requests).toHaveLength(1);
    expect(h.fire.requests[0]?.agentId).toBe('agent-1');
    expect(h.executions.single()?.agentId).toBe('agent-1');
  });

  test('a notify-only settle rule on an assigned card starts no run', async () => {
    const h = harness(
      rulesFor({ type: 'run_settled', outcomes: ['completed'] }, [
        { type: 'notify', targets: [{ targetKind: 'assignee' }], text: 'run finished' },
      ]),
    );
    await insertIssue(h, { assigneeAgentId: 'agent-1', assigneeActorId: 'actor-agent-1' });
    await h.useCase.handle(ORG, settledEvent());
    expect(h.fire.requests).toHaveLength(0);
    expect(h.executions.rows.size).toBe(1);
    expect(h.executions.single()).toBeNull();
    expect((await h.issues.findById(ORG, 'issue-1'))?.retryAt).toBeNull();
  });

  test('a blocked dispatch on an assign edge records a failed trail entry', async () => {
    const h = harness(assignRules());
    await insertIssue(h, {
      sourceId: null,
      branch: 'main',
      assigneeAgentId: null,
      assigneeActorId: null,
    });
    await h.useCase.handle(ORG, settledEvent());
    const stored = await h.issues.findById(ORG, 'issue-1');
    expect(h.fire.requests).toHaveLength(0);
    expect(h.executions.single()).toBeNull();
    expect(stored?.assigneeActorId).toBe('actor-agent-1');
    expect(stored?.fireTrail.at(-1)).toMatchObject({ statusKey: 'doing', outcome: 'failed' });
  });

  test('a settle assign edge with open blockers moves the card and starts no run', async () => {
    const rules = rulesFor({ type: 'run_settled', outcomes: ['completed'] }, [
      { type: 'assign', target: { kind: 'actor', actorId: 'actor-agent-1' } },
      { type: 'set_status', statusKey: 'work' },
    ]);
    const h = harness(rules, undefined, undefined, REVIEW_WORK_STATUSES, blockedDependencies());
    h.issues.rows.set('issue-2', issueRecord({ id: 'issue-2', statusKey: 'work' }));
    await insertIssue(h, { statusKey: 'review', assigneeAgentId: null, assigneeActorId: null });
    await h.useCase.handle(ORG, settledEvent());
    const stored = await h.issues.findById(ORG, 'issue-1');
    expect(stored).toMatchObject({ statusKey: 'work', assigneeAgentId: 'agent-1' });
    expect(stored).toMatchObject({ retryAt: null, blockedReason: null });
    expect(h.fire.requests).toHaveLength(0);
    expect(h.executions.single()).toBeNull();
  });

  test('assign in a non-started column changes the owner only', async () => {
    const h = harness(assignRules());
    await insertIssue(h, { statusKey: 'todo', assigneeAgentId: null, assigneeActorId: null });
    await h.useCase.handle(ORG, settledEvent());
    expect(h.fire.requests).toHaveLength(0);
    expect(h.executions.single()).toBeNull();
    expect((await h.issues.findById(ORG, 'issue-1'))?.assigneeActorId).toBe('actor-agent-1');
  });

  test('a card moved mid-run applies no rule action, no persist and no dispatch', async () => {
    const h = harness(
      rulesFor({ type: 'run_settled', outcomes: ['completed'] }, [
        { type: 'add_label', labelId: 'label-frontend' },
        { type: 'assign', target: { kind: 'actor', actorId: 'actor-agent-1' } },
      ]),
    );
    await insertIssue(
      h,
      {
        statusKey: 'todo',
        assigneeAgentId: 'agent-1',
        assigneeActorId: 'actor-agent-1',
        blockedReason: 'waiting',
      },
      { requestedStatus: 'doing' },
    );
    const before = await h.issues.findById(ORG, 'issue-1');
    await h.useCase.handle(ORG, settledEvent());
    expect(await h.issues.findById(ORG, 'issue-1')).toEqual(before);
    expect(h.fire.requests).toHaveLength(0);
    expect(h.events.issueChanges).toHaveLength(0);
  });

  test('a settled run without an execution row applies nothing', async () => {
    const h = harness(
      rulesFor({ type: 'run_settled', outcomes: ['completed'] }, [
        { type: 'add_label', labelId: 'label-frontend' },
        { type: 'redispatch' },
      ]),
    );
    await insertIssue(
      h,
      { assigneeAgentId: 'agent-1', assigneeActorId: 'actor-agent-1' },
      { requestedStatus: null },
    );
    const before = await h.issues.findById(ORG, 'issue-1');
    await h.useCase.handle(ORG, settledEvent());
    expect(await h.issues.findById(ORG, 'issue-1')).toEqual(before);
    expect(h.fire.requests).toHaveLength(0);
  });

  test('a listed cancelled outcome fires the rule; an unlisted one does not', async () => {
    const listed = harness(
      rulesFor({ type: 'run_settled', outcomes: ['completed', 'cancelled'] }, [
        { type: 'add_label', labelId: 'label-frontend' },
      ]),
    );
    await insertIssue(listed, { assigneeAgentId: null, assigneeActorId: null });
    await listed.useCase.handle(ORG, settledEvent('cancelled'));
    const listedStored = await listed.issues.findById(ORG, 'issue-1');
    expect(listedStored?.labels).toContain('label-frontend');

    const unlisted = harness(labelRules());
    await insertIssue(unlisted, { assigneeAgentId: null, assigneeActorId: null });
    await unlisted.useCase.handle(ORG, settledEvent('cancelled'));
    const unlistedStored = await unlisted.issues.findById(ORG, 'issue-1');
    expect(unlistedStored?.labels).not.toContain('label-frontend');
  });

  test('an attempts rule reads the current status snapshot of the settled run', async () => {
    const rules: BoardRuleRecord[] = [
      {
        id: 'rule-attempts',
        trigger: { type: 'run_settled', outcomes: ['completed'] },
        conditions: [{ type: 'attempts', scope: 'status', op: 'gte', value: 1 }],
        guards: [],
        actions: [{ type: 'add_label', labelId: 'label-frontend' }],
        position: 0,
        enabled: true,
        createdByUserId: null,
        createdByActorId: null,
        createdAt: NOW,
      },
    ];
    const withoutHistory = harness(rules);
    await insertIssue(withoutHistory, { assigneeAgentId: null, assigneeActorId: null });
    await withoutHistory.useCase.handle(ORG, settledEvent());
    const withoutStored = await withoutHistory.issues.findById(ORG, 'issue-1');
    expect(withoutStored?.labels).not.toContain('label-frontend');

    const withHistory = harness(
      rules,
      new MemoryIssueExecutionJournal([
        executionRow({ id: 'exec-1', outcome: 'completed', settledAt: NOW }),
      ]),
    );
    await insertIssue(withHistory, { assigneeAgentId: null, assigneeActorId: null });
    await withHistory.useCase.handle(ORG, settledEvent());
    const withStored = await withHistory.issues.findById(ORG, 'issue-1');
    expect(withStored?.labels).toContain('label-frontend');
  });

  test('a card stop marks the run cancelled: a rule listing cancelled still runs', async () => {
    const listed = harness(
      rulesFor({ type: 'run_settled', outcomes: ['completed', 'cancelled'] }, [
        { type: 'add_label', labelId: 'label-frontend' },
      ]),
    );
    await insertIssue(listed, { assigneeAgentId: null, assigneeActorId: null });
    await listed.useCase.handle(ORG, settledEvent('cancelled', { fromCancellation: true }));
    const listedStored = await listed.issues.findById(ORG, 'issue-1');
    expect(listedStored?.labels).toContain('label-frontend');

    const unlisted = harness(labelRules());
    await insertIssue(unlisted, { assigneeAgentId: null, assigneeActorId: null });
    await unlisted.useCase.handle(ORG, settledEvent('cancelled', { fromCancellation: true }));
    const unlistedStored = await unlisted.issues.findById(ORG, 'issue-1');
    expect(unlistedStored?.labels).not.toContain('label-frontend');
  });

  test('a cancelled rule does not resurrect a closed card: it may react, not assign or dispatch', async () => {
    const h = harness(
      rulesFor({ type: 'run_settled', outcomes: ['cancelled'] }, [
        { type: 'add_label', labelId: 'label-frontend' },
        { type: 'assign', target: { kind: 'actor', actorId: 'actor-agent-2' } },
      ]),
    );
    await insertIssue(h, {
      statusKey: 'done',
      closedAt: NOW,
      assigneeAgentId: null,
      assigneeActorId: null,
    });
    await h.useCase.handle(ORG, settledEvent('cancelled', { fromCancellation: true }));
    const stored = await h.issues.findById(ORG, 'issue-1');
    expect(stored?.labels.includes('label-frontend')).toBe(true);
    expect(stored?.assigneeAgentId).toBeNull();
    expect(stored?.statusKey).toBe('done');
    expect(stored?.closedAt).toBe(NOW);
    expect(h.fire.requests).toHaveLength(0);
  });

  test('redispatch on a non-started status writes a suppressed entry instead of a run', async () => {
    const h = harness(redispatchRules());
    await insertIssue(h, {
      statusKey: 'todo',
      assigneeAgentId: 'agent-1',
      assigneeActorId: 'actor-agent-1',
    });
    await h.useCase.handle(ORG, settledEvent());
    expect(h.fire.requests).toHaveLength(0);
    expect(h.executions.single()).toBeNull();
    expect((await h.issues.findById(ORG, 'issue-1'))?.fireTrail.at(-1)).toMatchObject({
      outcome: 'suppressed',
      reasonCode: 'status-not-started',
      ruleId: 'rule-1',
      error: 'redispatch only starts runs in started statuses: todo',
    });
  });

  test('a blocked redispatch start records a failed entry with a retry mark', async () => {
    const h = harness(redispatchRules());
    await insertIssue(h, { sourceId: null, branch: 'main', assigneeAgentId: 'agent-1' });
    await h.useCase.handle(ORG, settledEvent());
    const stored = await h.issues.findById(ORG, 'issue-1');
    expect(h.executions.single()).toBeNull();
    expect(stored?.retryAt).not.toBeNull();
    expect(stored?.fireTrail.at(-1)).toMatchObject({ outcome: 'failed', ruleId: 'rule-1' });
    expect(stored?.fireTrail.at(-1)?.error).toContain('needs a worktree for branch main');
  });

  test('redispatch starts a run for the current assignee with the rule recorded', async () => {
    const h = harness(redispatchRules());
    await insertIssue(h, { assigneeAgentId: 'agent-1', assigneeActorId: 'actor-agent-1' });
    await h.useCase.handle(ORG, settledEvent());
    expect(h.fire.requests).toHaveLength(1);
    expect(h.fire.requests[0]?.agentId).toBe('agent-1');
    expect(h.fire.requests[0]?.ruleId).toBe('rule-1');
    expect(h.fire.requests[0]?.reason).toBe('rule');
    expect(h.executions.single()?.agentId).toBe('agent-1');
  });

  test('a verdict-filtered rule fires only for the execution verdict', async () => {
    const rules = rulesFor(
      { type: 'run_settled', outcomes: ['completed'], verdicts: ['approved'] },
      [{ type: 'add_label', labelId: 'label-frontend' }],
    );
    const matching = harness(rules);
    await insertIssue(
      matching,
      { assigneeAgentId: null, assigneeActorId: null },
      { verdict: 'approved' },
    );
    await matching.useCase.handle(ORG, settledEvent());
    const matchingStored = await matching.issues.findById(ORG, 'issue-1');
    expect(matchingStored?.labels).toContain('label-frontend');

    const otherVerdict = harness(rules);
    await insertIssue(
      otherVerdict,
      { assigneeAgentId: null, assigneeActorId: null },
      { verdict: 'rejected' },
    );
    await otherVerdict.useCase.handle(ORG, settledEvent());
    const otherStored = await otherVerdict.issues.findById(ORG, 'issue-1');
    expect(otherStored?.labels).not.toContain('label-frontend');

    const noVerdict = harness(rules);
    await insertIssue(noVerdict, { assigneeAgentId: null, assigneeActorId: null });
    await noVerdict.useCase.handle(ORG, settledEvent());
    const noVerdictStored = await noVerdict.issues.findById(ORG, 'issue-1');
    expect(noVerdictStored?.labels).not.toContain('label-frontend');
  });

  test('redispatch for an unassigned issue starts no run', async () => {
    const h = harness(redispatchRules());
    await insertIssue(h, { assigneeAgentId: null, assigneeActorId: null });
    await h.useCase.handle(ORG, settledEvent());
    expect(h.fire.requests).toHaveLength(0);
    expect(h.executions.single()).toBeNull();
  });

  test('a rejected review moves the card to work and assigns the coder exactly once', async () => {
    const h = harness(
      reviewRejectedRules(),
      new MemoryIssueExecutionJournal([]),
      undefined,
      REVIEW_WORK_STATUSES,
    );
    await insertIssue(
      h,
      { statusKey: 'review', assigneeAgentId: null, assigneeActorId: null },
      { verdict: 'rejected' },
    );
    await h.useCase.handle(ORG, settledEvent());
    const stored = await h.issues.findById(ORG, 'issue-1');
    expect(stored?.statusKey).toBe('work');
    expect(stored?.assigneeAgentId).toBe('agent-1');
    expect(h.fire.requests).toHaveLength(1);
    expect(h.fire.requests[0]?.agentId).toBe('agent-1');
  });
});
