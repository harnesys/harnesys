import { describe, expect, test } from 'bun:test';
import { IssueHasActiveRunException } from '../../domain/issue/issue.error.ts';
import { assignmentHarness, StubRunControl } from './assignment.service.fixture.ts';
import { MemoryIssueExecutions } from './dispatch-issue-execution.fakes.ts';

const ORG = 'org-1';
const NOW = '2026-01-01T00:00:00.000Z';

describe('AssignmentService', () => {
  test('same actor is a no-op and writes no ledger row', async () => {
    const h = await assignmentHarness({});
    const assigned = await h.service.assign({
      orgId: ORG,
      issueId: 'issue-1',
      target: { kind: 'actor', actorId: 'actor-user-1' },
      byActorId: 'actor-user-1',
      reason: 'manual',
    });
    expect(assigned.changed).toBe(true);
    const again = await h.service.assign({
      orgId: ORG,
      issueId: 'issue-1',
      target: { kind: 'actor', actorId: 'actor-user-1' },
      byActorId: 'actor-agent-1',
      reason: 'manual',
    });
    expect(again.changed).toBe(false);
    expect(h.assignments.writes).toHaveLength(1);
  });

  test('unassign clears the snapshot and writes a ledger row', async () => {
    const h = await assignmentHarness({});
    await h.service.assign({
      orgId: ORG,
      issueId: 'issue-1',
      target: { kind: 'actor', actorId: 'actor-agent-1' },
      byActorId: 'actor-user-1',
      reason: 'manual',
    });
    const result = await h.service.unassign({
      orgId: ORG,
      issueId: 'issue-1',
      byActorId: 'actor-user-1',
    });
    expect(result.issue.assigneeActorId).toBeNull();
    expect(result.issue.assignedAt).toBeNull();
    expect(h.assignments.writes).toHaveLength(2);
    expect(h.assignments.writes[1]?.toActorId).toBeNull();
  });

  test('refuses reassignment during an active run and stops it when asked', async () => {
    const executions = new MemoryIssueExecutions();
    executions.rows.set('exec-1', {
      id: 'exec-1',
      orgId: ORG,
      issueId: 'issue-1',
      runId: 'run-1',
      agentId: 'agent-1',
      worktreeId: null,
      correlationId: 'corr',
      leaseEpoch: 1,
      state: 'active',
      requestedStatus: 'todo',
      ruleId: null,
      profileId: null,
      createdAt: NOW,
      updatedAt: NOW,
    });
    const runControl = new StubRunControl();
    const h = await assignmentHarness({ executions, runControl });
    await expect(
      h.service.assign({
        orgId: ORG,
        issueId: 'issue-1',
        target: { kind: 'actor', actorId: 'actor-user-1' },
        byActorId: 'actor-user-1',
        reason: 'manual',
      }),
    ).rejects.toBeInstanceOf(IssueHasActiveRunException);
    runControl.stopActiveRun = async () => {
      runControl.stops += 1;
      executions.rows.delete('exec-1');
      return true;
    };
    const assigned = await h.service.assign({
      orgId: ORG,
      issueId: 'issue-1',
      target: { kind: 'actor', actorId: 'actor-user-1' },
      byActorId: 'actor-user-1',
      reason: 'manual',
      stopActiveRun: true,
    });
    expect(assigned.changed).toBe(true);
    expect(runControl.stops).toBe(1);
  });

  test('human assignment writes one personal assignment notification and skips self', async () => {
    const h = await assignmentHarness({});
    await h.service.assign({
      orgId: ORG,
      issueId: 'issue-1',
      target: { kind: 'actor', actorId: 'actor-user-1' },
      byActorId: 'actor-agent-1',
      reason: 'manual',
    });
    expect(h.notifications.calls).toHaveLength(1);
    await h.service.unassign({
      orgId: ORG,
      issueId: 'issue-1',
      byActorId: 'actor-agent-1',
    });
    await h.service.assign({
      orgId: ORG,
      issueId: 'issue-1',
      target: { kind: 'actor', actorId: 'actor-user-1' },
      byActorId: 'actor-user-1',
      reason: 'manual',
    });
    expect(h.notifications.calls).toHaveLength(1);
  });

  test('departure unassigns open cards with a departure ledger row', async () => {
    const h = await assignmentHarness({});
    await h.service.assign({
      orgId: ORG,
      issueId: 'issue-1',
      target: { kind: 'actor', actorId: 'actor-agent-1' },
      byActorId: 'actor-user-1',
      reason: 'manual',
    });
    const result = await h.service.departActor({
      orgId: ORG,
      actorId: 'actor-agent-1',
    });
    expect(result.issueIds).toEqual(['issue-1']);
    expect(h.assignments.writes.at(-1)).toMatchObject({
      fromActorId: 'actor-agent-1',
      toActorId: null,
      reason: 'departure',
    });
    const current = await h.issues.findById(ORG, 'issue-1');
    expect(current?.assigneeActorId).toBeNull();
  });

  test('department lead resolves the active human lead', async () => {
    const h = await assignmentHarness({});
    const result = await h.service.assign({
      orgId: ORG,
      issueId: 'issue-1',
      target: { kind: 'department-lead', departmentId: 'unit-1' },
      byActorId: 'actor-agent-1',
      reason: 'manual',
    });
    expect(result.issue.assigneeActorId).toBe('actor-user-1');
  });
});
