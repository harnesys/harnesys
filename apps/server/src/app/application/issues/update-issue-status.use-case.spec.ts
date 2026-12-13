import { describe, expect, test } from 'bun:test';
import {
  IssueExecutionActiveException,
  IssueHasActiveRunException,
} from '../../domain/issue/issue.error.ts';
import {
  assignedIssue,
  blockerDependency,
  buildHarness,
  moveBody,
  NOW,
  ORG_ID,
  openIssues,
  RUN_ID,
  seedActiveRun,
} from './update-issue-status.fixtures.ts';

describe('UpdateIssueStatusUseCase unknown statusKey', () => {
  test('move fails with the invalid key, the board keys and issue_board_list guidance', async () => {
    const { useCase } = await buildHarness({ issues: openIssues(), dependencies: [] });

    await expect(
      useCase.execute({
        orgId: ORG_ID,
        issueId: 'issue-1',
        body: moveBody({ statusKey: 'no_such_status' }),
      }),
    ).rejects.toThrow(
      'unknown statusKey: no_such_status (board statuses: backlog, todo, in_progress, done; see issue_board_list)',
    );
  });
});

describe('UpdateIssueStatusUseCase fire suppression', () => {
  test('open blockers suppress an explicit assignee and the result names the blockers', async () => {
    const { useCase, fire } = await buildHarness({
      issues: openIssues(),
      dependencies: [blockerDependency()],
    });

    const result = await useCase.execute({
      orgId: ORG_ID,
      issueId: 'issue-1',
      body: moveBody({ assigneeAgentId: 'agent-1' }),
    });

    expect(result.statusKey).toBe('in_progress');
    expect(result.assigneeKind).toBe('agent');
    expect(result.assigneeActorId).not.toBeNull();
    expect(result.fireSuppressed?.blockers).toEqual([{ id: 'issue-2', title: 'Wait for API' }]);
    expect(result.fireSuppressed?.message).toContain('no agent was fired');
    expect(fire.requests).toHaveLength(0);
  });

  test('open blockers suppress a rule assignment and the result names the blockers', async () => {
    const { useCase, fire } = await buildHarness({
      issues: openIssues(),
      dependencies: [blockerDependency()],
      rules: [
        {
          id: 'rule-1',
          trigger: { type: 'status_entered', statusKey: 'in_progress' },
          conditions: [],
          guards: [],
          actions: [{ type: 'assign', target: { kind: 'actor', actorId: 'actor-agent-1' } }],
          position: 0,
          enabled: true,
          createdByUserId: null,
          createdByActorId: null,
          createdAt: NOW,
        },
      ],
    });

    const result = await useCase.execute({
      orgId: ORG_ID,
      issueId: 'issue-1',
      body: moveBody({}),
    });

    expect(result.statusKey).toBe('in_progress');
    expect(result.fireSuppressed?.blockers).toEqual([{ id: 'issue-2', title: 'Wait for API' }]);
    expect(fire.requests).toHaveLength(0);
  });

  test('a clean move carries no fireSuppressed field', async () => {
    const { useCase } = await buildHarness({ issues: openIssues(), dependencies: [] });

    const result = await useCase.execute({
      orgId: ORG_ID,
      issueId: 'issue-1',
      body: moveBody({}),
    });

    expect(result.statusKey).toBe('in_progress');
    expect(result.fireSuppressed).toBeUndefined();
  });
});

describe('UpdateIssueStatusUseCase atomic persist', () => {
  test('a rejected assignment rolls the status write back', async () => {
    const h = await buildHarness({
      issues: [assignedIssue('todo', 'agent-1')],
      dependencies: [],
      rules: [
        {
          id: 'rule-1',
          trigger: { type: 'status_entered', statusKey: 'in_progress' },
          conditions: [],
          guards: [],
          actions: [{ type: 'assign', target: { kind: 'actor', actorId: 'actor-user-1' } }],
          position: 0,
          enabled: true,
          createdByUserId: null,
          createdByActorId: null,
          createdAt: NOW,
        },
      ],
    });
    await seedActiveRun(h, { agentId: 'agent-2', statusKey: 'todo' });

    await expect(
      h.useCase.execute({ orgId: ORG_ID, issueId: 'issue-1', body: moveBody({}) }),
    ).rejects.toBeInstanceOf(IssueHasActiveRunException);

    const stored = await h.issues.findById(ORG_ID, 'issue-1');
    expect(stored?.statusKey).toBe('todo');
    expect(stored?.assigneeActorId).toBe('actor-agent-1');
    expect(h.executions.rows.get('exec-active')?.state).toBe('active');
  });

  test('a human assignment notification failure never fails a committed move', async () => {
    const h = await buildHarness({
      issues: openIssues(),
      dependencies: [],
      rules: [
        {
          id: 'rule-1',
          trigger: { type: 'status_entered', statusKey: 'in_progress' },
          conditions: [],
          guards: [],
          actions: [{ type: 'assign', target: { kind: 'actor', actorId: 'actor-user-1' } }],
          position: 0,
          enabled: true,
          createdByUserId: null,
          createdByActorId: null,
          createdAt: NOW,
        },
      ],
    });
    h.notifications.failing = true;

    const result = await h.useCase.execute({
      orgId: ORG_ID,
      issueId: 'issue-1',
      body: moveBody({}),
    });

    expect(result.statusKey).toBe('in_progress');
    expect(result.assigneeActorId).toBe('actor-user-1');
    expect((await h.issues.findById(ORG_ID, 'issue-1'))?.statusKey).toBe('in_progress');
    expect(h.transactions.afterCommitFailures).toBe(1);
    expect(h.notifications.humanAssigned).toHaveLength(0);
  });
});

describe('UpdateIssueStatusUseCase self handoff', () => {
  test('the run agent moving the card marks its execution handoff and starts no second run', async () => {
    const h = await buildHarness({
      issues: [{ ...assignedIssue('todo', 'agent-1'), blockedReason: 'waiting on a guard' }],
      dependencies: [],
      rules: [
        {
          id: 'rule-1',
          trigger: { type: 'status_entered', statusKey: 'in_progress' },
          conditions: [],
          guards: [],
          actions: [{ type: 'assign', target: { kind: 'actor', actorId: 'actor-agent-2' } }],
          position: 0,
          enabled: true,
          createdByUserId: null,
          createdByActorId: null,
          createdAt: NOW,
        },
      ],
    });
    await seedActiveRun(h, { agentId: 'agent-1', statusKey: 'todo' });

    const result = await h.useCase.execute({
      orgId: ORG_ID,
      issueId: 'issue-1',
      actorAgentId: 'agent-1',
      body: moveBody({}),
    });

    expect(result.statusKey).toBe('in_progress');
    expect(result.assigneeActorId).toBe('actor-agent-2');
    expect(h.executions.rows.get('exec-active')?.state).toBe('handoff');
    expect(h.executions.rows.get('exec-active')?.runId).toBe(RUN_ID);
    expect(h.executions.rows.size).toBe(1);
    expect(h.fire.requests).toHaveLength(0);
    const stored = await h.issues.findById(ORG_ID, 'issue-1');
    expect(stored?.statusKey).toBe('in_progress');
    expect(stored?.blockedReason).toBe('waiting on a guard');
  });

  test('a failing assignment after a self move leaves the marker, column and run untouched', async () => {
    const h = await buildHarness({
      issues: [assignedIssue('todo', 'agent-1')],
      dependencies: [],
      rules: [
        {
          id: 'rule-1',
          trigger: { type: 'status_entered', statusKey: 'in_progress' },
          conditions: [],
          guards: [],
          actions: [{ type: 'assign', target: { kind: 'actor', actorId: 'actor-user-1' } }],
          position: 0,
          enabled: true,
          createdByUserId: null,
          createdByActorId: null,
          createdAt: NOW,
        },
      ],
    });
    await seedActiveRun(h, { agentId: 'agent-1', statusKey: 'todo' });
    h.assignments.rejectNextWrite = true;

    await expect(
      h.useCase.execute({
        orgId: ORG_ID,
        issueId: 'issue-1',
        actorAgentId: 'agent-1',
        body: moveBody({}),
      }),
    ).rejects.toThrow('assignment rejected');

    expect(h.executions.rows.get('exec-active')?.state).toBe('active');
    expect(h.executions.rows.get('exec-active')?.runId).toBe(RUN_ID);
    const stored = await h.issues.findById(ORG_ID, 'issue-1');
    expect(stored?.statusKey).toBe('todo');
    expect(stored?.assigneeActorId).toBe('actor-agent-1');
  });

  test('a cascade back onto the run column is not a handoff and keeps the run active', async () => {
    const h = await buildHarness({
      issues: [assignedIssue('in_progress', 'agent-1')],
      dependencies: [],
      rules: [
        {
          id: 'rule-1',
          trigger: { type: 'status_entered', statusKey: 'done' },
          conditions: [],
          guards: [],
          actions: [
            { type: 'set_status', statusKey: 'todo' },
            { type: 'assign', target: { kind: 'actor', actorId: 'actor-agent-1' } },
          ],
          position: 0,
          enabled: true,
          createdByUserId: null,
          createdByActorId: null,
          createdAt: NOW,
        },
      ],
    });
    await seedActiveRun(h, { agentId: 'agent-1', statusKey: 'todo' });

    const result = await h.useCase.execute({
      orgId: ORG_ID,
      issueId: 'issue-1',
      actorAgentId: 'agent-1',
      body: moveBody({ statusKey: 'done' }),
    });

    expect(result.statusKey).toBe('todo');
    expect(h.executions.rows.get('exec-active')?.state).toBe('active');
    expect(h.executions.rows.size).toBe(1);
    expect(h.fire.requests).toHaveLength(0);
  });

  test('another actor moving the card keeps the 409 and the old column', async () => {
    const h = await buildHarness({
      issues: [assignedIssue('todo', 'agent-1')],
      dependencies: [],
    });
    await seedActiveRun(h, { agentId: 'agent-1', statusKey: 'todo' });

    await expect(
      h.useCase.execute({
        orgId: ORG_ID,
        issueId: 'issue-1',
        actorAgentId: 'agent-2',
        body: moveBody({ assigneeAgentId: 'agent-2' }),
      }),
    ).rejects.toBeInstanceOf(IssueExecutionActiveException);

    expect((await h.issues.findById(ORG_ID, 'issue-1'))?.statusKey).toBe('todo');
    expect(h.executions.rows.get('exec-active')?.state).toBe('active');
    expect(h.fire.requests).toHaveLength(0);
  });
});
