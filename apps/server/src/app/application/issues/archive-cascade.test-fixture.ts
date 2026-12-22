import type { IssuePublic, ThreadSummary } from '@harnesys/contracts';
import type {
  IssueBoardInsert,
  IssueBoardPatch,
  IssueBoardRecord,
  SavedBoardRule,
} from '../../domain/issue/board.ts';
import { IssueBoardRepositoryPort } from '../../domain/issue/board-repository.port.ts';
import type {
  IssueBoardWindowPage,
  IssueInsert,
  IssuePatch,
  IssueRecord,
} from '../../domain/issue/issue.ts';
import type { IssueDomainEvent } from '../../domain/issue/issue-events.port.ts';
import { IssueEventsPort } from '../../domain/issue/issue-events.port.ts';
import { IssueRepositoryPort } from '../../domain/issue/issue-repository.port.ts';
import type { ThreadPatch, ThreadRecord } from '../../domain/thread/thread.ts';
import { ThreadRepositoryPort } from '../../domain/thread/thread-repository.port.ts';
import { memoryThread } from '../threads/thread.fakes.ts';
import { ThreadBroadcastNotifier } from '../threads/thread-broadcast.notifier.ts';
import { ThreadSummaryAssembler } from '../threads/thread-summary.assembler.ts';
import { BoardScriptRunService } from './board-script-run.service.ts';
import { BoardWorkflowRunService } from './board-workflow-run.service.ts';
import { IssuePublicService } from './issue-public.service.ts';
import { SetIssueArchiveUseCase } from './set-issue-archive.use-case.ts';
import { SetIssueBoardArchiveUseCase } from './set-issue-board-archive.use-case.ts';

export const ORG = 'org-1';
export const OLD = '2026-01-01T00:00:00.000Z';

export class ArchiveIssues extends IssueRepositoryPort {
  readonly rows = new Map<string, IssueRecord>();

  seed(issue: IssueRecord): IssueRecord {
    this.rows.set(issue.id, issue);
    return issue;
  }

  async listByOrg(orgId: string): Promise<IssueRecord[]> {
    return [...this.rows.values()].filter((row) => row.orgId === orgId).map((row) => ({ ...row }));
  }

  async findById(orgId: string, id: string): Promise<IssueRecord | undefined> {
    const row = this.rows.get(id);
    return row && row.orgId === orgId ? { ...row } : undefined;
  }

  async listChildren(orgId: string, parentIssueId: string): Promise<IssueRecord[]> {
    return [...this.rows.values()]
      .filter((row) => row.orgId === orgId && row.parentIssueId === parentIssueId)
      .map((row) => ({ ...row }));
  }

  async update(orgId: string, id: string, patch: IssuePatch): Promise<IssueRecord> {
    const row = this.rows.get(id);
    if (!row || row.orgId !== orgId) {
      throw new Error(`issue not found: ${id}`);
    }
    const next = { ...row, ...patch };
    this.rows.set(id, next);
    return { ...next };
  }

  listByBoardWindow(): Promise<IssueBoardWindowPage> {
    throw new Error('not used');
  }

  findByBoardAndClientKey(): Promise<IssueRecord | undefined> {
    return Promise.resolve(undefined);
  }

  insert(_rec: IssueInsert): Promise<IssueRecord> {
    throw new Error('not used');
  }

  delete(): Promise<void> {
    return Promise.resolve();
  }

  clearLabelFromAll(): Promise<void> {
    return Promise.resolve();
  }
}

export class ArchiveBoards extends IssueBoardRepositoryPort {
  readonly rows = new Map<string, IssueBoardRecord>();

  seed(board: IssueBoardRecord): IssueBoardRecord {
    this.rows.set(board.id, board);
    return board;
  }

  async listByOrg(
    orgId: string,
    options?: { includeArchived?: boolean },
  ): Promise<IssueBoardRecord[]> {
    const rows = [...this.rows.values()].filter((board) => board.orgId === orgId);
    if (options?.includeArchived === true) {
      return rows;
    }
    return rows.filter((board) => board.status !== 'archived' && board.archivedAt === null);
  }

  async findById(orgId: string, id: string): Promise<IssueBoardRecord | undefined> {
    const row = this.rows.get(id);
    return row && row.orgId === orgId ? row : undefined;
  }

  async update(orgId: string, id: string, patch: IssueBoardPatch): Promise<IssueBoardRecord> {
    const row = this.rows.get(id);
    if (!row || row.orgId !== orgId) {
      throw new Error(`board not found: ${id}`);
    }
    const { maxRunsPerStatus, ...rest } = patch;
    const next: IssueBoardRecord = {
      ...row,
      ...rest,
      ...(maxRunsPerStatus !== undefined ? { maxRunsPerStatus: maxRunsPerStatus ?? 10 } : {}),
    };
    this.rows.set(id, next);
    return next;
  }

  insert(_rec: IssueBoardInsert): Promise<IssueBoardRecord> {
    throw new Error('not used');
  }

  delete(): Promise<void> {
    return Promise.resolve();
  }

  addStatus(): Promise<never> {
    throw new Error('not used');
  }

  updateStatus(): Promise<never> {
    throw new Error('not used');
  }

  removeStatus(): Promise<void> {
    return Promise.resolve();
  }

  reorderStatuses(): Promise<void> {
    return Promise.resolve();
  }

  saveRule(): Promise<SavedBoardRule> {
    throw new Error('not used');
  }

  removeRule(): Promise<void> {
    return Promise.resolve();
  }

  reorderRules(): Promise<void> {
    return Promise.resolve();
  }
}

export class IssueThreads extends ThreadRepositoryPort {
  readonly rows = new Map<string, ThreadRecord>();

  seed(thread: Partial<ThreadRecord> & Pick<ThreadRecord, 'id'>): ThreadRecord {
    const record = memoryThread(thread);
    this.rows.set(record.id, record);
    return record;
  }

  async listByOrg(orgId: string): Promise<ThreadRecord[]> {
    return [...this.rows.values()].filter((thread) => thread.orgId === orgId);
  }

  async listByIssue(orgId: string, issueId: string): Promise<ThreadRecord[]> {
    return [...this.rows.values()].filter(
      (thread) => thread.orgId === orgId && thread.issueId === issueId,
    );
  }

  async findById(orgId: string, id: string): Promise<ThreadRecord | undefined> {
    const row = this.rows.get(id);
    return row && row.orgId === orgId ? row : undefined;
  }

  async patch(orgId: string, id: string, patch: ThreadPatch): Promise<ThreadRecord> {
    const row = await this.findById(orgId, id);
    if (!row) {
      throw new Error(`thread not found: ${id}`);
    }
    const next = { ...row, ...patch };
    this.rows.set(id, next);
    return next;
  }

  listActiveRuns(): Promise<never> {
    throw new Error('not used');
  }

  findActiveRun(): Promise<never> {
    throw new Error('not used');
  }

  findByDmKey(): Promise<never> {
    throw new Error('not used');
  }

  findLatestChatWithAgent(): Promise<never> {
    throw new Error('not used');
  }

  insert(): Promise<never> {
    throw new Error('not used');
  }

  updateTitle(): Promise<never> {
    throw new Error('not used');
  }

  touch(): Promise<never> {
    throw new Error('not used');
  }

  delete(): Promise<never> {
    throw new Error('not used');
  }

  deleteByAgent(): Promise<never> {
    throw new Error('not used');
  }

  findByIssueAndAgent(): Promise<never> {
    throw new Error('not used');
  }

  threadIdsWithRuns(): Promise<never> {
    throw new Error('not used');
  }

  threadHasRuns(): Promise<never> {
    throw new Error('not used');
  }

  lockForDeletion(): Promise<never> {
    throw new Error('not used');
  }
}

export class RecordingIssueEvents extends IssueEventsPort {
  readonly events: IssueDomainEvent[] = [];

  subscribe(): () => void {
    return () => {};
  }

  emit(_orgId: string, event: IssueDomainEvent): void {
    this.events.push(event);
  }
}

export function setupArchiveCascade() {
  const issues = new ArchiveIssues();
  const boards = new ArchiveBoards();
  const threads = new IssueThreads();
  const events = new RecordingIssueEvents();
  const published: Array<{ id: string; archivedAt: string | null }> = [];
  const cancels: string[] = [];
  const assembler: ThreadSummaryAssembler = Object.assign(
    Object.create(ThreadSummaryAssembler.prototype),
    {
      execute: async ({ thread }: { thread: ThreadRecord }) =>
        ({ id: thread.id, archivedAt: thread.archivedAt }) as ThreadSummary,
    },
  );
  const notifier: ThreadBroadcastNotifier = Object.assign(
    Object.create(ThreadBroadcastNotifier.prototype),
    {
      publishSummary: async (_orgId: string, summary: ThreadSummary) => {
        published.push({ id: summary.id, archivedAt: summary.archivedAt ?? null });
      },
    },
  );
  const scripts: BoardScriptRunService = Object.assign(
    Object.create(BoardScriptRunService.prototype),
    {
      cancelForIssue: async (_orgId: string, issueId: string) => {
        cancels.push(`script:${issueId}`);
      },
    },
  );
  const workflows: BoardWorkflowRunService = Object.assign(
    Object.create(BoardWorkflowRunService.prototype),
    {
      cancelForIssue: async (_orgId: string, issueId: string) => {
        cancels.push(`workflow:${issueId}`);
      },
    },
  );
  const publics: IssuePublicService = Object.assign(Object.create(IssuePublicService.prototype), {
    one: async (_orgId: string, issue: IssueRecord) =>
      ({ id: issue.id, archivedAt: issue.archivedAt }) as IssuePublic,
  });
  const setIssueArchive = new SetIssueArchiveUseCase(
    issues,
    events,
    publics,
    threads,
    assembler,
    notifier,
    scripts,
    workflows,
  );
  const setBoardArchive = new SetIssueBoardArchiveUseCase(boards, events, issues, setIssueArchive);
  const issueEvents = () =>
    events.events.filter(
      (event): event is Extract<IssueDomainEvent, { type: 'issue' }> => event.type === 'issue',
    );
  const boardEvents = () =>
    events.events.filter(
      (event): event is Extract<IssueDomainEvent, { type: 'board' }> => event.type === 'board',
    );
  return {
    issues,
    boards,
    threads,
    published,
    cancels,
    issueEvents,
    boardEvents,
    setIssueArchive,
    setBoardArchive,
  };
}
