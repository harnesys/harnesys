import { describe, expect, test } from 'bun:test';
import { BOARD_TEMPLATES } from '@harnesys/contracts';
import { MemoryIssues } from '../../application/issues/create-issue.use-case.fakes.ts';
import {
  issueRecord,
  RecordingEvents,
  SilentLogger,
} from '../../application/issues/dispatch-issue-execution.fakes.ts';
import type {
  ReconcileIssueRequest,
  ReconcileIssueUseCase,
} from '../../application/issues/reconcile-issue.use-case.ts';
import type { IssueBoardRecord } from '../../domain/issue/board.ts';
import type { IssueDependencyRecord } from '../../domain/issue/issue.ts';
import { IssueReconcilerAdapter } from './issue-reconciler.adapter.ts';

const ORG = 'org-1';
const NOW = '2026-01-01T00:00:00.000Z';

function board(): IssueBoardRecord {
  return {
    id: 'board-1',
    orgId: ORG,
    name: 'Board',
    description: '',
    color: '#000000',
    icon: 'box',
    status: 'active',
    archivedAt: null,
    createdAt: NOW,
    updatedAt: NOW,
    statuses: BOARD_TEMPLATES.dev.statuses.map((status) => ({ ...status })),
    rules: [],
  } as IssueBoardRecord;
}

function dependency(): IssueDependencyRecord {
  return {
    orgId: ORG,
    issueId: 'issue-1',
    dependsOnIssueId: 'issue-2',
    type: 'blocks',
    createdAt: NOW,
  };
}

interface Recorder {
  calls: ReconcileIssueRequest[];
  execute: (request: ReconcileIssueRequest) => Promise<void>;
}

function recordingReconcile(): Recorder {
  const calls: ReconcileIssueRequest[] = [];
  return {
    calls,
    execute: async (request) => {
      calls.push(request);
    },
  };
}

function buildAdapter(input: {
  reconcile: Pick<ReconcileIssueUseCase, 'execute'>;
  issues: MemoryIssues;
  dependencies: { listAll: (orgId: string) => Promise<IssueDependencyRecord[]> };
}): IssueReconcilerAdapter {
  const boards = { listByOrg: async () => [board()], findById: async () => board() } as never;
  const orgs = { list: () => [] } as never;
  const worktreeEvents = { subscribe: () => () => undefined } as never;
  return new IssueReconcilerAdapter(
    input.reconcile as ReconcileIssueUseCase,
    input.issues,
    boards,
    input.dependencies as never,
    orgs,
    new RecordingEvents(),
    worktreeEvents,
    new SilentLogger(),
  );
}

describe('issue reconciler coalescing', () => {
  test('a signal during an in-flight pass runs exactly one extra pass', async () => {
    const issues = new MemoryIssues();
    issues.rows.set('issue-1', issueRecord({ id: 'issue-1', statusKey: 'todo' }));
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const calls: ReconcileIssueRequest[] = [];
    const adapter = buildAdapter({
      reconcile: {
        execute: async (request) => {
          calls.push(request);
          if (calls.length === 1) {
            await gate;
          }
        },
      },
      issues,
      dependencies: { listAll: async () => [] },
    });

    const first = adapter.reconcileIssue(ORG, 'issue-1');
    const second = adapter.reconcileIssue(ORG, 'issue-1');
    const third = adapter.reconcileIssue(ORG, 'issue-1');
    expect(calls).toHaveLength(1);

    release();
    await Promise.all([first, second, third]);

    expect(calls).toHaveLength(2);
  });

  test('an org pass reads the dependency snapshot once for every card', async () => {
    const issues = new MemoryIssues();
    issues.rows.set('issue-1', issueRecord({ id: 'issue-1', statusKey: 'todo' }));
    issues.rows.set('issue-2', issueRecord({ id: 'issue-2', statusKey: 'in_progress' }));
    const rows = [dependency()];
    const recorder = recordingReconcile();
    let reads = 0;
    const adapter = buildAdapter({
      reconcile: recorder,
      issues,
      dependencies: {
        listAll: async () => {
          reads += 1;
          return rows;
        },
      },
    });

    await adapter.reconcileOrg(ORG);

    expect(reads).toBe(1);
    expect(recorder.calls).toHaveLength(2);
    expect(recorder.calls[0]?.dependencies).toEqual(rows);
    expect(recorder.calls[1]?.dependencies).toEqual(rows);
  });
});
