import { describe, expect, test } from 'bun:test';
import {
  blockerDependency,
  buildHarness,
  moveBody,
  NOW,
  ORG_ID,
  openIssues,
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
