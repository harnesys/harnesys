import { describe, expect, test } from 'bun:test';
import { Logger } from '@harnesys/brix';
import { ARCHIVE_CLEANUP_KINDS, type ArchiveCleanupKind } from '@harnesys/contracts';
import {
  type ArchiveInboxPurgeCounts,
  ArchiveRetentionStorePort,
} from '../../domain/archive/archive-retention.port.ts';
import { PurgeArchivedUseCase } from './purge-archived.use-case.ts';

const ORG = 'org-1';
const CUTOFF = '2026-01-01T00:00:00.000Z';

class NullLogger extends Logger {
  child(): Logger {
    return this;
  }
  debug(): void {}
  info(): void {}
  warn(): void {}
  error(): void {}
}

interface Calls {
  events: string[];
}

type FakeKind = 'threads' | 'issues' | 'boards' | 'evals' | 'dashboards' | 'triggers';

class FakeStore extends ArchiveRetentionStorePort {
  idLists: Record<FakeKind, string[]> = {
    threads: ['thread-1'],
    issues: ['issue-1'],
    boards: ['board-1'],
    evals: ['bench-1'],
    dashboards: ['dashboard-1'],
    triggers: ['trigger-1'],
  };
  workflowDefinitions = 2;
  workflowRuns = 3;
  inbox: ArchiveInboxPurgeCounts = { notifications: 4, approvals: 1 };
  triggerArtifactsPurged: string[] = [];
  listed: string[] = [];
  constructor(private readonly calls: Calls) {
    super();
  }
  private async ids(kind: FakeKind): Promise<string[]> {
    this.listed.push(kind);
    return this.idLists[kind];
  }
  override listArchivedThreadIds(): Promise<string[]> {
    return this.ids('threads');
  }
  override listArchivedIssueIds(): Promise<string[]> {
    return this.ids('issues');
  }
  override listArchivedBoardIds(): Promise<string[]> {
    return this.ids('boards');
  }
  override listArchivedEvalBenchIds(): Promise<string[]> {
    return this.ids('evals');
  }
  override listArchivedDashboardIds(): Promise<string[]> {
    return this.ids('dashboards');
  }
  override listArchivedTriggerInstanceIds(): Promise<string[]> {
    return this.ids('triggers');
  }
  override purgeArchivedInbox(): Promise<ArchiveInboxPurgeCounts> {
    this.calls.events.push('inbox');
    return Promise.resolve(this.inbox);
  }
  override purgeArchivedWorkflowDefinitions(): Promise<number> {
    this.calls.events.push('workflows');
    return Promise.resolve(this.workflowDefinitions);
  }
  override purgeArchivedWorkflowDefinition(): Promise<boolean> {
    return Promise.resolve(true);
  }
  override purgeArchivedWorkflowRuns(): Promise<number> {
    this.calls.events.push('workflowRuns');
    return Promise.resolve(this.workflowRuns);
  }
  override purgeArchivedWorkflowRun(): Promise<boolean> {
    return Promise.resolve(true);
  }
  override purgeTriggerInstanceArtifacts(_orgId: string, instanceId: string): Promise<void> {
    this.triggerArtifactsPurged.push(instanceId);
    return Promise.resolve();
  }
}

function build(options?: { failThreadIds?: string[] }) {
  const calls: Calls = { events: [] };
  const store = new FakeStore(calls);
  const deleteThread = {
    execute: async ({ threadId }: { threadId: string }) => {
      calls.events.push(`thread:${threadId}`);
      if (options?.failThreadIds?.includes(threadId)) {
        throw new Error('thread failed');
      }
    },
  } as never;
  const deleteIssue = {
    execute: async ({ issueId }: { issueId: string }) => {
      calls.events.push(`issue:${issueId}`);
    },
  } as never;
  const deleteBoard = {
    execute: async ({ boardId }: { boardId: string }) => {
      calls.events.push(`board:${boardId}`);
    },
  } as never;
  const deleteEvalBench = {
    execute: async ({ benchId }: { benchId: string }) => {
      calls.events.push(`eval:${benchId}`);
    },
  } as never;
  const deleteDashboard = {
    execute: async ({ dashboardId }: { dashboardId: string }) => {
      calls.events.push(`dashboard:${dashboardId}`);
    },
  } as never;
  const automations = {
    remove: async (_orgId: string, instanceId: string) => {
      calls.events.push(`automation:${instanceId}`);
    },
  } as never;
  const terminalRecords = [
    { id: 'terminal-old', archivedAt: '2025-12-01T00:00:00.000Z' },
    { id: 'terminal-recent', archivedAt: '2026-02-01T00:00:00.000Z' },
    { id: 'terminal-live' },
  ];
  const deletedTerminals: string[] = [];
  const terminals = {
    listArchived: () => terminalRecords.filter((record) => record.archivedAt != null),
    delete: (sessionId: string) => {
      calls.events.push(`terminal:${sessionId}`);
      deletedTerminals.push(sessionId);
      return true;
    },
  } as never;
  const useCase = new PurgeArchivedUseCase(
    store,
    deleteThread,
    deleteIssue,
    deleteBoard,
    deleteEvalBench,
    deleteDashboard,
    automations,
    terminals,
    new NullLogger(),
  );
  return { useCase, store, calls, deletedTerminals };
}

describe('PurgeArchivedUseCase', () => {
  test('purges every kind child-before-parent and returns per-kind counts', async () => {
    const { useCase, store, calls, deletedTerminals } = build();
    const result = await useCase.execute({ orgId: ORG, cutoff: CUTOFF, excludedKinds: [] });

    expect(result.deleted).toEqual({
      inbox: 5,
      terminals: 1,
      automations: 1,
      evals: 1,
      workflows: 2,
      workflowRuns: 3,
      dashboards: 1,
      boards: 1,
      issues: 1,
      threads: 1,
    });
    expect(result.total).toBe(17);
    expect(deletedTerminals).toEqual(['terminal-old']);
    expect(store.triggerArtifactsPurged).toEqual(['trigger-1']);

    const order = calls.events.filter((event) =>
      /^(thread|issue|board|workflow|dashboard|automation|eval|inbox|terminal)/.test(event),
    );
    expect(order).toEqual([
      'terminal:terminal-old',
      'workflowRuns',
      'workflows',
      'dashboard:dashboard-1',
      'automation:trigger-1',
      'eval:bench-1',
      'inbox',
      'thread:thread-1',
      'issue:issue-1',
      'board:board-1',
    ]);
  });

  test('never touches excluded kinds or lists their records', async () => {
    const { useCase, store, calls, deletedTerminals } = build();
    const excluded: ArchiveCleanupKind[] = [
      'threads',
      'issues',
      'boards',
      'workflows',
      'workflowRuns',
      'automations',
      'terminals',
      'inbox',
    ];
    const result = await useCase.execute({ orgId: ORG, cutoff: CUTOFF, excludedKinds: excluded });

    expect(result.deleted.threads).toBe(0);
    expect(result.deleted.issues).toBe(0);
    expect(result.deleted.boards).toBe(0);
    expect(result.deleted.workflows).toBe(0);
    expect(result.deleted.workflowRuns).toBe(0);
    expect(result.deleted.automations).toBe(0);
    expect(result.deleted.terminals).toBe(0);
    expect(result.deleted.inbox).toBe(0);
    expect(result.deleted.evals).toBe(1);
    expect(result.deleted.dashboards).toBe(1);
    expect(deletedTerminals).toEqual([]);
    expect(store.listed).toEqual(['dashboards', 'evals']);
    expect(calls.events).toEqual(['dashboard:dashboard-1', 'eval:bench-1']);
    expect(Object.keys(result.deleted).sort()).toEqual([...ARCHIVE_CLEANUP_KINDS].sort());
  });

  test('continues past per-item failures and counts only successful deletes', async () => {
    const { useCase, store } = build({ failThreadIds: ['thread-1'] });
    const result = await useCase.execute({ orgId: ORG, cutoff: CUTOFF });
    expect(result.deleted.threads).toBe(0);
    expect(result.deleted.issues).toBe(1);
    expect(store.listed).toContain('threads');
  });

  test('is idempotent when store lists are empty', async () => {
    const { useCase, store } = build();
    store.idLists = {
      threads: [],
      issues: [],
      boards: [],
      evals: [],
      dashboards: [],
      triggers: [],
    };
    store.workflowDefinitions = 0;
    store.workflowRuns = 0;
    store.inbox = { notifications: 0, approvals: 0 };
    const result = await useCase.execute({ orgId: ORG, cutoff: CUTOFF });
    expect(result.deleted).toMatchObject({
      inbox: 0,
      automations: 0,
      evals: 0,
      workflows: 0,
      workflowRuns: 0,
      dashboards: 0,
      boards: 0,
      issues: 0,
      threads: 0,
    });
    expect(result.total).toBe(1); // the fake in-memory terminal remains older than cutoff
  });
});
