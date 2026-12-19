import { describe, expect, test } from 'bun:test';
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
import { boardScriptStdin } from './board-script-harness.ts';
import { BoardScriptRunService } from './board-script-run.service.ts';
import { BoardScriptSettleBus } from './board-script-settle-bus.ts';

class SilentLogger extends Logger {
  child(): Logger {
    return this;
  }

  info(): void {}

  debug(): void {}

  warn(): void {}

  error(): void {}
}

class MemoryScriptRuns extends IssueScriptRunRepositoryPort {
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
    return (await this.listByIssue(orgId, issueId, 100)).filter((row) => row.status === 'running');
  }

  async interruptRunning(orgId: string, now: string, summary: string): Promise<number> {
    let changed = 0;
    for (const [id, row] of this.rows) {
      if (row.orgId === orgId && row.status === 'running') {
        changed += 1;
        this.rows.set(id, {
          ...row,
          status: 'failed',
          outcome: 'failed',
          summary,
          settledAt: now,
          updatedAt: now,
        });
      }
    }
    return changed;
  }
}

function issueOf(): IssueRecord {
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

function harness(input: { cwd?: string | null } = {}) {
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
    findById: (orgId: string, id: string) => runs.findById(orgId, id),
    listByIssue: (orgId: string, issueId: string, limit?: number) =>
      runs.listByIssue(orgId, issueId, limit),
    listActive: (orgId: string, issueId: string) => runs.listActive(orgId, issueId),
    interruptRunning: (orgId: string, now: string, summary: string) =>
      runs.interruptRunning(orgId, now, summary),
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

function request(script: Partial<TriggerScript>, verdicts: string[] = ['valid']) {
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
    phase: 'gate' as const,
    comment: 'always' as const,
  };
}

describe('BoardScriptRunService', () => {
  test('stdin document carries card context without the script command or args', () => {
    const issue = issueOf();
    const doc = JSON.parse(
      boardScriptStdin({
        run: { step: 'lint', phase: 'gate' },
        orgId: 'org-1',
        issue,
        board: { id: 'board-1', name: 'Board' },
        workspace: '/work',
        firedAt: '2026-01-01T00:00:00.000Z',
      }),
    ) as Record<string, unknown>;
    expect(doc.kind).toBe('board-script');
    expect(doc.step).toBe('lint');
    expect(doc.statusKey).toBe('n2');
    expect(JSON.stringify(doc)).not.toContain('command');
    expect(doc.script).toBeUndefined();
  });

  test('runs a script in the card workspace and settles its verdict', async () => {
    const h = harness();
    await h.service.schedule({
      orgId: 'org-1',
      issue: h.issue,
      board: { id: 'board-1', name: 'Board' },
      requests: [
        request({
          command: `printf '%s' '{"verdict":"valid","summary":"package ok","diagnostics":{"count":3}}'`,
        }),
      ],
      sourceToken: 'test-1',
    });
    await h.service.drain();
    expect(h.runs.rows.size).toBe(1);
    const run = [...h.runs.rows.values()][0];
    expect(run?.status).toBe('completed');
    expect(run?.verdict).toBe('valid');
    expect(run?.summary).toBe('package ok');
    expect(run?.diagnostics).toEqual({ count: 3 });
    expect(run?.cwd).toBe(process.cwd());
    expect(h.comments).toHaveLength(1);
    expect(h.comments[0]?.body).toContain('Script step `validate`: completed · valid');
    expect(h.settled).toHaveLength(1);
    expect(h.events).toHaveLength(1);
  });

  test('keeps non-zero exits as infrastructure failures, not verdicts', async () => {
    const h = harness();
    await h.service.schedule({
      orgId: 'org-1',
      issue: h.issue,
      board: { id: 'board-1', name: 'Board' },
      requests: [request({ command: 'echo broken >&2; exit 3' }, ['valid', 'invalid'])],
      sourceToken: 'test-2',
    });
    await h.service.drain();
    const run = [...h.runs.rows.values()][0];
    expect(run?.status).toBe('failed');
    expect(run?.outcome).toBe('failed');
    expect(run?.verdict).toBeNull();
    expect(run?.summary).toContain('exit 3');
    expect(run?.stderrTail).toContain('broken');
  });

  test('fails closed when the card has no resolvable workspace', async () => {
    const h = harness({ cwd: null });
    await h.service.schedule({
      orgId: 'org-1',
      issue: h.issue,
      board: { id: 'board-1', name: 'Board' },
      requests: [request({ command: 'echo should-not-run' })],
      sourceToken: 'test-3',
    });
    await h.service.drain();
    const run = [...h.runs.rows.values()][0];
    expect(run?.status).toBe('failed');
    expect(run?.summary).toContain('workspace unavailable');
    expect(h.comments[0]?.body).toContain('workspace unavailable');
  });

  test('does not schedule a duplicate step while the same step is active', async () => {
    const h = harness();
    const slow = request({ command: 'sleep 0.1; printf \'%s\' \'{"verdict":"valid"}\'' });
    await h.service.schedule({
      orgId: 'org-1',
      issue: h.issue,
      board: { id: 'board-1', name: 'Board' },
      requests: [slow],
      sourceToken: 'test-4a',
    });
    await h.service.schedule({
      orgId: 'org-1',
      issue: h.issue,
      board: { id: 'board-1', name: 'Board' },
      requests: [slow],
      sourceToken: 'test-4b',
    });
    await h.service.drain();
    expect(h.runs.rows.size).toBe(1);
  });
});
