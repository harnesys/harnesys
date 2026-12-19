import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { BOARD_TEMPLATES } from '@harnesys/contracts';
import type { RunLifecycleStore, RunRecord } from 'harnesys';
import type { AppConfig } from '../../../config.schema.ts';
import { AppConfigSchema } from '../../../config.schema.ts';
import {
  bindOrgTransactions,
  unbindOrgTransactions,
} from '../../domain/persistence/transaction-context.ts';
import { IssueExecutionAdapter } from '../org-sqlite/issue-execution.adapter.ts';
import { PersistenceProvider } from '../persistence/persistence-provider.ts';
import { PostgresPersistenceProvider } from '../persistence/postgres/postgres-persistence-provider.ts';
import { RecordingLogger } from '../persistence/sqlite/persistence-session.fixture.ts';
import { SqlitePersistenceProvider } from '../persistence/sqlite/sqlite-persistence-provider.ts';
import { OrgTransactionStore } from '../persistence/transaction/org-transaction.store.ts';
import { IssueBoardRepositoryAdapter } from './board-repository.adapter.ts';
import { createTestLayout } from './board-repository.test-layout.ts';
import { IssueAssignmentAdapter } from './issue-assignment.adapter.ts';
import { IssueAttachmentRepositoryAdapter } from './issue-attachment-repository.adapter.ts';
import { IssueCommentRepositoryAdapter } from './issue-comment-repository.adapter.ts';
import { IssueDependencyRepositoryAdapter } from './issue-dependency-repository.adapter.ts';
import { IssueRepositoryAdapter } from './issue-repository.adapter.ts';
import { IssueLabelRepositoryAdapter } from './label-repository.adapter.ts';

const DATABASE_URL = process.env.DATABASE_URL?.trim() ?? '';
export const RUN_POSTGRES = /^postgres(ql)?:\/\//.test(DATABASE_URL);

export interface Harness {
  provider: PersistenceProvider;
  issues: IssueRepositoryAdapter;
  boards: IssueBoardRepositoryAdapter;
  labels: IssueLabelRepositoryAdapter;
  comments: IssueCommentRepositoryAdapter;
  dependencies: IssueDependencyRepositoryAdapter;
  assignments: IssueAssignmentAdapter;
  attachments: IssueAttachmentRepositoryAdapter;
  executions: IssueExecutionAdapter;
  cleanup(orgId: string): Promise<void>;
  close(): Promise<void>;
}

function postgresConfig(databaseUrl: string): AppConfig {
  return AppConfigSchema.parse({
    server: {},
    app: { name: 'Harnesys', version: 'test' },
    storage: { mode: '', databaseUrl },
  });
}

function sqliteHarness(): Harness {
  const home = mkdtempSync(join(tmpdir(), 'harnesys-issues-int-'));
  const layout = createTestLayout(home);
  const provider = new SqlitePersistenceProvider(layout);
  const transactions = new OrgTransactionStore(provider, new RecordingLogger());
  bindOrgTransactions(transactions);
  return {
    ...adaptersOf(provider, transactions),
    cleanup: async () => undefined,
    close: async () => {
      unbindOrgTransactions();
      rmSync(home, { recursive: true, force: true });
    },
  };
}

function postgresHarness(): Harness {
  const provider = new PostgresPersistenceProvider(postgresConfig(DATABASE_URL));
  const transactions = new OrgTransactionStore(provider, new RecordingLogger());
  bindOrgTransactions(transactions);
  return {
    ...adaptersOf(provider, transactions),
    cleanup: async (orgId) => {
      const session = await provider.openOrg(orgId);
      const db = session.kysely;
      await db.deleteFrom('issue_assignments').where('org_id', '=', orgId).execute();
      await db.deleteFrom('issue_dependencies').where('org_id', '=', orgId).execute();
      await db.deleteFrom('issue_attachments').where('org_id', '=', orgId).execute();
      await db.deleteFrom('issue_comments').where('org_id', '=', orgId).execute();
      await db.deleteFrom('issue_executions').where('org_id', '=', orgId).execute();
      await db.deleteFrom('issue_script_runs').where('org_id', '=', orgId).execute();
      await db.deleteFrom('issues').where('org_id', '=', orgId).execute();
      await db.deleteFrom('board_rules').where('org_id', '=', orgId).execute();
      await db.deleteFrom('board_statuses').where('org_id', '=', orgId).execute();
      await db.deleteFrom('issue_boards').where('org_id', '=', orgId).execute();
      await db.deleteFrom('issue_labels').where('org_id', '=', orgId).execute();
    },
    close: async () => {
      unbindOrgTransactions();
      await provider.onModuleDestroy();
    },
  };
}

function adaptersOf(
  provider: PersistenceProvider,
  transactions: OrgTransactionStore,
): Omit<Harness, 'cleanup' | 'close'> {
  return {
    provider,
    issues: new IssueRepositoryAdapter(provider, transactions),
    boards: new IssueBoardRepositoryAdapter(provider, transactions),
    labels: new IssueLabelRepositoryAdapter(provider),
    comments: new IssueCommentRepositoryAdapter(provider),
    dependencies: new IssueDependencyRepositoryAdapter(provider),
    assignments: new IssueAssignmentAdapter(provider, transactions),
    attachments: new IssueAttachmentRepositoryAdapter(provider),
    executions: new IssueExecutionAdapter(provider),
  };
}

export type HarnessFactory = () => Harness;

const postgresSuite: [string, HarnessFactory, boolean] = ['postgres', postgresHarness, true];

export const suites: Array<[string, HarnessFactory, boolean]> = [
  ['sqlite', sqliteHarness, false],
  ...(RUN_POSTGRES ? [postgresSuite] : []),
];

export function orgId(label: string): string {
  return `${label}-${crypto.randomUUID()}`;
}

export function now(): string {
  return new Date().toISOString();
}

export async function createBoard(
  h: Harness,
  org: string,
  withIssue: boolean,
): Promise<{ boardId: string; issueId: string }> {
  const created = now();
  const boardId = crypto.randomUUID();
  await h.boards.insert({
    id: boardId,
    orgId: org,
    name: 'Board',
    description: '',
    color: '#000000',
    icon: 'box',
    status: 'active',
    archivedAt: null,
    createdAt: created,
    updatedAt: created,
    statuses: BOARD_TEMPLATES.simple.statuses.map((status) => ({ ...status })),
  });
  const issueId = crypto.randomUUID();
  if (withIssue) {
    await h.issues.insert({
      id: issueId,
      orgId: org,
      boardId,
      title: 'Issue',
      description: '',
      statusKey: 'todo',
      priority: 3,
      type: 'task',
      createdByActorId: null,
      labels: [],
      parentIssueId: null,
      startDate: null,
      dueDate: null,
      closedAt: null,
      fireTrail: [],
      sourceId: null,
      workspaceSubpath: null,
      branch: null,
      worktreeOnStatus: null,
      archivedAt: null,
      createdAt: created,
      updatedAt: created,
    });
  }
  return { boardId, issueId };
}

class StubLifecycle implements RunLifecycleStore {
  constructor(private readonly status: string | null) {}

  async get(): Promise<RunRecord | null> {
    return this.status === null ? null : ({ status: this.status } as RunRecord);
  }

  async create(): Promise<never> {
    throw new Error('not used');
  }

  async activeByThread(): Promise<never> {
    throw new Error('not used');
  }

  async listActiveByAgent(): Promise<never> {
    throw new Error('not used');
  }

  async listActiveByThreads(): Promise<never> {
    throw new Error('not used');
  }

  async childrenByParent(): Promise<never> {
    throw new Error('not used');
  }

  async claim(): Promise<never> {
    throw new Error('not used');
  }

  async transition(): Promise<never> {
    throw new Error('not used');
  }

  async renewLease(): Promise<never> {
    throw new Error('not used');
  }

  async listClaimable(): Promise<never> {
    throw new Error('not used');
  }

  async listDueTimers(): Promise<never> {
    throw new Error('not used');
  }

  async listWaitingAwait(): Promise<never> {
    throw new Error('not used');
  }

  async listStaleRunning(): Promise<never> {
    throw new Error('not used');
  }
}

export function lifecycleWith(status: string | null): RunLifecycleStore {
  return new StubLifecycle(status);
}
