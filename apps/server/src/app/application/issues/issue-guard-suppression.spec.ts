import { describe, expect, test } from 'bun:test';
import type { IssueBoardRecord } from '../../domain/issue/board.ts';
import type { IssuePatch } from '../../domain/issue/issue.ts';
import type { IssueRepositoryPort } from '../../domain/issue/issue-repository.port.ts';
import { SnapshotTransactions } from './assignment-persist.fakes.ts';
import { MemoryBoards, MemoryIssues } from './create-issue.use-case.fakes.ts';
import { issueRecord, NOW } from './dispatch-issue-execution.fakes.ts';
import {
  persistSuppressedGuardFire,
  persistSuppressedGuardTransition,
} from './issue-guard-suppression.ts';

function recordingIssues(patches: IssuePatch[]): IssueRepositoryPort {
  return {
    update: async (_orgId: string, _issueId: string, patch: IssuePatch) => {
      patches.push(patch);
      return issueRecord(patch);
    },
  } as never;
}

function transitionBoard(): IssueBoardRecord {
  return {
    id: 'board-1',
    orgId: 'org-1',
    name: 'Board',
    description: '',
    color: '#000000',
    icon: 'box',
    status: 'active',
    archivedAt: null,
    createdAt: NOW,
    updatedAt: NOW,
    statuses: [
      { key: 'todo', label: 'Todo', category: 'started', order: 0, isEntry: true },
      { key: 'doing', label: 'Doing', category: 'started', order: 1, isEntry: false },
    ],
    rules: [],
  };
}

describe('persistSuppressedGuardFire reason codes', () => {
  test('a skip-only suppression stays codeless', async () => {
    const patches: IssuePatch[] = [];
    await persistSuppressedGuardFire(recordingIssues(patches), {
      orgId: 'org-1',
      issue: issueRecord({ fireTrail: [] }),
      agentId: 'agent-1',
      statusKey: 'doing',
      reason: 'rule',
      now: NOW,
      blockedReason: null,
    });
    const entry = patches[0]?.fireTrail?.at(-1);
    expect(entry).toMatchObject({ outcome: 'suppressed' });
    expect(entry?.reasonCode).toBeUndefined();
  });

  test('a blocking suppression is coded blocked-by-guard', async () => {
    const patches: IssuePatch[] = [];
    await persistSuppressedGuardFire(recordingIssues(patches), {
      orgId: 'org-1',
      issue: issueRecord({ fireTrail: [] }),
      agentId: 'agent-1',
      statusKey: 'doing',
      reason: 'rule',
      now: NOW,
      blockedReason: 'a required label is missing',
    });
    const entry = patches[0]?.fireTrail?.at(-1);
    expect(entry?.reasonCode).toBe('blocked-by-guard');
  });
});

describe('persistSuppressedGuardTransition atomicity', () => {
  test('a rejected assignment rolls the status, trail and blocker back', async () => {
    const issues = new MemoryIssues();
    issues.rows.set('issue-1', issueRecord({ fireTrail: [], blockedReason: null }));
    const assignments = {
      assign: async () => {
        throw new Error('assignment rejected');
      },
    } as never;
    const deps = {
      issues,
      boards: new MemoryBoards(transitionBoard()),
      assignments,
      transactions: new SnapshotTransactions(issues),
    };

    await expect(
      persistSuppressedGuardTransition(deps, {
        orgId: 'org-1',
        issue: issueRecord({ fireTrail: [], blockedReason: null }),
        resolved: {
          finalStatusKey: 'doing',
          assignment: { ruleId: null },
          reason: 'rule',
        } as never,
        assignmentTarget: { kind: 'actor', actorId: 'actor-user-1' },
        labelIds: [],
        now: NOW,
        blockedReason: 'a required label is missing',
        agentId: 'agent-1',
        byActorId: null,
      }),
    ).rejects.toThrow('assignment rejected');

    const stored = issues.rows.get('issue-1');
    expect(stored?.statusKey).toBe('todo');
    expect(stored?.blockedReason).toBeNull();
    expect(stored?.fireTrail).toHaveLength(0);
  });
});
