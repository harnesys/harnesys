import { Logger } from '@harnesys/brix';
import type { TriggerScript } from '@harnesys/contracts';
import type {
  IssueCommentInsert,
  IssueCommentRecord,
  IssueRecord,
} from '../../domain/issue/issue.ts';
import type {
  IssueScriptRun,
  IssueScriptRunInsert,
  IssueScriptRunSettle,
} from '../../domain/issue/issue-script-run.ts';
import { IssueScriptRunRepositoryPort } from '../../domain/issue/issue-script-run-repository.port.ts';
import { type BoardScriptRequest, BoardScriptRunService } from './board-script-run.service.ts';
import { BoardScriptSettleBus } from './board-script-settle-bus.ts';

export class SilentLogger extends Logger {
  child(): Logger {
    return this;
  }

  info(): void {}

  debug(): void {}

  warn(): void {}

  error(): void {}
}

export class MemoryScriptRuns extends IssueScriptRunRepositoryPort {
  readonly rows = new Map<string, IssueScriptRun>();

  async insert(rec: IssueScriptRunInsert): Promise<IssueScriptRun> {
    const row: IssueScriptRun = {
      ...rec,
      status: 'running',
      outcome: null,
      verdict: null,
      exitCode: null,
      durationMs: null,
      summary: null,
      diagnostics: null,
      stdoutTail: null,
      stderrTail: null,
      cwd: null,
      matchedRuleId: null,
      handledAt: null,
      settledAt: null,
    };
    this.rows.set(row.id, row);
    return row;
  }

  async settle(
    orgId: string,
    id: string,
    patch: IssueScriptRunSettle,
  ): Promise<IssueScriptRun | undefined> {
    const row = this.rows.get(id);
    if (row === undefined || row.orgId !== orgId || row.status !== 'running') {
      return undefined;
    }
    const next: IssueScriptRun = { ...row, ...patch, status: patch.outcome };
    this.rows.set(id, next);
    return next;
  }

  async setMatchedRule(
    orgId: string,
    id: string,
    ruleId: string | null,
    updatedAt: string,
  ): Promise<void> {
    const row = this.rows.get(id);
    if (row !== undefined && row.orgId === orgId) {
      this.rows.set(id, { ...row, matchedRuleId: ruleId, updatedAt });
    }
  }

  async markHandled(orgId: string, id: string, updatedAt: string): Promise<void> {
    const row = this.rows.get(id);
    if (row !== undefined && row.orgId === orgId && row.handledAt === null) {
      this.rows.set(id, { ...row, handledAt: updatedAt, updatedAt });
    }
  }

  async findById(orgId: string, id: string): Promise<IssueScriptRun | undefined> {
    const row = this.rows.get(id);
    return row?.orgId === orgId ? row : undefined;
  }

  async listByIssue(orgId: string, issueId: string, limit = 20): Promise<IssueScriptRun[]> {
    return [...this.rows.values()]
      .filter((row) => row.orgId === orgId && row.issueId === issueId)
      .sort((left, right) => right.createdAt.localeCompare(left.createdAt))
      .slice(0, limit);
  }

  async listActive(orgId: string, issueId: string): Promise<IssueScriptRun[]> {
    return [...this.rows.values()].filter(
      (row) => row.orgId === orgId && row.issueId === issueId && row.status === 'running',
    );
  }

  async listRunning(orgId: string): Promise<IssueScriptRun[]> {
    return [...this.rows.values()].filter((row) => row.orgId === orgId && row.status === 'running');
  }

  async listUnhandled(orgId: string, limit = 20): Promise<IssueScriptRun[]> {
    return [...this.rows.values()]
      .filter((row) => row.orgId === orgId && row.status !== 'running' && row.handledAt === null)
      .sort((left, right) => left.createdAt.localeCompare(right.createdAt))
      .slice(0, limit);
  }

  async latestGate(
    orgId: string,
    issueId: string,
    since: string,
    statusKey?: string,
    step?: string,
  ): Promise<IssueScriptRun | undefined> {
    return [...this.rows.values()]
      .filter(
        (row) =>
          row.orgId === orgId &&
          row.issueId === issueId &&
          row.phase === 'gate' &&
          row.createdAt >= since &&
          (statusKey === undefined || row.requestedStatus === statusKey) &&
          (step === undefined || row.step === step),
      )
      .sort((left, right) => {
        const byCreated = right.createdAt.localeCompare(left.createdAt);
        return byCreated === 0 ? right.id.localeCompare(left.id) : byCreated;
      })[0];
  }
}

export function issueOf(): IssueRecord {
  return {
    id: 'issue-1',
    orgId: 'org-1',
    boardId: 'board-1',
    title: 'Check research package',
    description: 'desc',
    statusKey: 'n2',
    priority: 2,
    type: 'task',
    assigneeAgentId: null,
    assigneeActorId: null,
    assignee: null,
    assignedByActorId: null,
    assignedBy: null,
    assignedAt: null,
    createdByActorId: null,
    createdBy: null,
    labels: [],
    parentIssueId: null,
    startDate: null,
    dueDate: null,
    closedAt: null,
    fireTrail: [],
    blockedReason: null,
    retryAt: null,
    sourceId: 'source-1',
    workspaceSubpath: null,
    branch: null,
    worktreeOnStatus: null,
    archivedAt: null,
    statusEnteredAt: '2026-01-01T00:00:00.000Z',
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  };
}

export function harness(input: { cwd?: string | null } = {}) {
  const runs = new MemoryScriptRuns();
  const comments: IssueCommentInsert[] = [];
  const events: unknown[] = [];
  const settled: IssueScriptRun[] = [];
  const issue = issueOf();
  const bus = new BoardScriptSettleBus();
  bus.subscribe((_orgId, run) => {
    settled.push(run);
  });
  const issues = {
    findById: async (orgId: string, id: string) =>
      orgId === issue.orgId && id === issue.id ? issue : undefined,
    update: async () => issue,
  } as never;
  const runsAdapter = {
    insert: (rec: IssueScriptRunInsert) => runs.insert(rec),
    settle: (orgId: string, id: string, patch: IssueScriptRunSettle) =>
      runs.settle(orgId, id, patch),
    setMatchedRule: (orgId: string, id: string, ruleId: string | null, updatedAt: string) =>
      runs.setMatchedRule(orgId, id, ruleId, updatedAt),
    markHandled: (orgId: string, id: string, updatedAt: string) =>
      runs.markHandled(orgId, id, updatedAt),
    findById: (orgId: string, id: string) => runs.findById(orgId, id),
    listByIssue: (orgId: string, issueId: string, limit?: number) =>
      runs.listByIssue(orgId, issueId, limit),
    listActive: (orgId: string, issueId: string) => runs.listActive(orgId, issueId),
    listRunning: (orgId: string) => runs.listRunning(orgId),
    listUnhandled: (orgId: string, limit?: number) => runs.listUnhandled(orgId, limit),
    latestGate: (
      orgId: string,
      issueId: string,
      since: string,
      statusKey?: string,
      step?: string,
    ) => runs.latestGate(orgId, issueId, since, statusKey, step),
  } as never;
  const service = new BoardScriptRunService(
    runsAdapter,
    issues,
    { findLatestByIssue: async () => null } as never,
    {
      insert: async (rec: IssueCommentInsert): Promise<IssueCommentRecord> => {
        comments.push(rec);
        return {
          id: rec.id,
          orgId: rec.orgId,
          issueId: rec.issueId,
          authorType: rec.authorType,
          authorAgentId: rec.authorAgentId,
          authorActorId: rec.authorActorId,
          author: null,
          body: rec.body,
          createdAt: rec.createdAt,
        };
      },
    } as never,
    {
      emit: (_orgId: string, event: unknown) => {
        events.push(event);
      },
    } as never,
    {
      resolve: async () => (input.cwd === undefined ? process.cwd() : input.cwd),
    } as never,
    bus,
    new SilentLogger(),
  );
  return { service, runs, comments, events, settled, issue };
}

export function request(
  script: Partial<TriggerScript>,
  verdicts: string[] = ['valid'],
  overrides: Partial<BoardScriptRequest> = {},
): BoardScriptRequest {
  const spec: TriggerScript = {
    command: 'true',
    shell: 'bash',
    timeoutS: 5,
    ...script,
  };
  return {
    ruleId: 'rule-1',
    step: 'validate',
    script: spec,
    verdicts,
    phase: 'gate',
    comment: 'always',
    ...overrides,
  };
}
