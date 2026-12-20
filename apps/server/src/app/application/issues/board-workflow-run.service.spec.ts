import { describe, expect, test } from 'bun:test';
import { Logger } from '@harnesys/brix';
import type {
  WorkflowCapabilities,
  WorkflowRun,
  WorkflowRunStatus,
  WorkflowSpec,
} from '@harnesys/contracts';
import { IssueWorkflowRunMemoryAdapter } from '../../infra/issues/issue-workflow-run-memory.adapter.ts';
import type { IssueRecord } from '../../domain/issue/issue.ts';
import type { IssueWorkflowRun } from '../../domain/issue/issue-workflow-run.ts';
import {
  type PublishedWorkflowVersion,
  type ResolvePublishedWorkflowInput,
  WorkflowBoardStartPort,
  type WorkflowBoardStartInput,
  type WorkflowBoardStartResult,
  WorkflowDefinitionLookupPort,
} from '../../domain/issue/workflow-board.port.ts';
import { BoardWorkflowRunService } from './board-workflow-run.service.ts';
import { BoardWorkflowSettleBus } from './board-workflow-settle-bus.ts';

const ORG = 'org-1';
const NOW = '2026-12-03T00:00:00.000Z';
const RULE_ID = '11111111-1111-4111-8111-111111111111';
const WORKFLOW_ID = '99999999-9999-4999-8999-999999999999';
const VERSION_ID = '88888888-8888-4888-8888-888888888888';
const RUN_ID = '77777777-7777-4777-8777-777777777777';

export class SilentLogger extends Logger {
  child(): Logger {
    return this;
  }

  info(): void {}
  debug(): void {}
  warn(): void {}
  error(): void {}
}

export function workflowRun(parts: Partial<WorkflowRun> = {}): WorkflowRun {
  return {
    id: RUN_ID,
    orgId: ORG,
    definitionId: WORKFLOW_ID,
    versionId: VERSION_ID,
    definitionName: 'Audit',
    versionNumber: 2,
    origin: 'board_rule',
    initiator: null,
    status: 'running',
    outcome: null,
    inputs: {},
    outputs: null,
    verdict: null,
    usage: {
      usd: 0,
      tokens: 0,
      steps: 0,
      agentCalls: 0,
      cacheReadTokens: 0,
      cacheWriteTokens: 0,
    },
    createdAt: NOW,
    startedAt: NOW,
    settledAt: null,
    ...parts,
  };
}

export class FakeWorkflowLookup extends WorkflowDefinitionLookupPort {
  constructor(private readonly version: PublishedWorkflowVersion | null) {
    super();
  }

  async resolvePublished(
    _input: ResolvePublishedWorkflowInput,
  ): Promise<PublishedWorkflowVersion | undefined> {
    return this.version ?? undefined;
  }

  override async resolvePublishedVersion(): Promise<PublishedWorkflowVersion | undefined> {
    return this.version ?? undefined;
  }

  override async workflowExists(): Promise<boolean> {
    return this.version !== null;
  }
}

export function publishedWorkflow(): PublishedWorkflowVersion {
  return {
    workflowId: WORKFLOW_ID,
    versionId: VERSION_ID,
    versionNumber: 2,
    slug: 'audit',
    name: 'Audit',
    tags: [],
    spec: { schemaVersion: 1, meta: { name: 'Audit', tags: [] }, inputs: {}, outputs: {}, phases: [], graph: { nodes: [], edges: [] } } as WorkflowSpec,
    outputSchema: {
      type: 'object',
      properties: { verdict: { type: 'string', enum: ['pass', 'reject'] } },
    },
    capabilities: {
      agents: [],
      tools: [],
      usesScripts: false,
      usesIssueOps: false,
      usesNotify: false,
      usesHuman: false,
      usesWorktrees: false,
      usesSubflows: false,
      subflowWorkflowIds: [],
    } as WorkflowCapabilities,
    contentHash: 'hash',
    publishedAt: NOW,
  };
}

export class FakeWorkflowStartPort extends WorkflowBoardStartPort {
  readonly runs = new Map<string, WorkflowRun>();
  readonly starts: WorkflowBoardStartInput[] = [];
  readonly cancels: Array<{ runId: string; reason: string }> = [];
  status: WorkflowRunStatus = 'running';

  constructor(private readonly runId = RUN_ID) {
    super();
  }

  async start(input: WorkflowBoardStartInput): Promise<WorkflowBoardStartResult> {
    this.starts.push(input);
    const run = workflowRun({ id: this.runId, status: this.status });
    this.runs.set(run.id, run);
    return { run };
  }

  async getRun(input: { orgId: string; runId: string }): Promise<WorkflowRun | null> {
    return this.runs.get(input.runId) ?? null;
  }

  override async findByIdempotencyKey(input: {
    orgId: string;
    idempotencyKey: string;
  }): Promise<WorkflowRun | null> {
    const match = this.starts.find((start) => start.idempotencyKey === input.idempotencyKey);
    return match === undefined ? null : (this.runs.get(this.runId) ?? null);
  }

  override async cancel(input: { orgId: string; runId: string; reason: string }): Promise<void> {
    this.cancels.push({ runId: input.runId, reason: input.reason });
  }

  finish(status: WorkflowRunStatus, outputs: unknown = null): void {
    const run = this.runs.get(this.runId);
    if (run === undefined) {
      return;
    }
    this.runs.set(
      run.id,
      workflowRun({
        ...run,
        status,
        outcome: workflowOutcome(status),
        outputs,
        verdict:
          typeof outputs === 'object' && outputs !== null && 'verdict' in outputs
            ? String((outputs as { verdict: unknown }).verdict)
            : null,
        settledAt: NOW,
      }),
    );
  }
}

function workflowOutcome(status: WorkflowRunStatus) {
  return status === 'completed' || status === 'failed' || status === 'cancelled' || status === 'timeout'
    ? status
    : null;
}

export function issueRecord(parts: Partial<IssueRecord> = {}): IssueRecord {
  return {
    id: 'issue-1',
    orgId: ORG,
    boardId: 'board-1',
    title: 'Fix',
    description: '',
    statusKey: 'review',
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
    sourceId: null,
    workspaceSubpath: null,
    branch: null,
    worktreeOnStatus: null,
    archivedAt: null,
    createdAt: NOW,
    updatedAt: NOW,
    ...parts,
  };
}

export function harness(options: { status?: WorkflowRunStatus; unpublished?: boolean } = {}) {
  const runs = new IssueWorkflowRunMemoryAdapter();
  let issue = issueRecord();
  const issueUpdates: Array<{ blockedReason?: string | null }> = [];
  const issues = {
    findById: async (_orgId: string, id: string) => (id === issue.id ? issue : undefined),
    update: async (_orgId: string, _id: string, patch: Partial<IssueRecord>) => {
      issueUpdates.push({ blockedReason: patch.blockedReason ?? null });
      issue = { ...issue, ...patch };
      return issue;
    },
  };
  const comments = {
    insert: async (rec: { id: string; issueId: string; body: string }) => ({
      ...rec,
      authorType: 'agent',
      authorAgentId: null,
      authorActorId: null,
      createdAt: NOW,
    }),
  };
  const events = { emit: () => {} };
  const bus = new BoardWorkflowSettleBus();
  const start = new FakeWorkflowStartPort();
  start.status = options.status ?? 'running';
  const lookup = new FakeWorkflowLookup(options.unpublished === true ? null : publishedWorkflow());
  const service = new BoardWorkflowRunService(
    runs,
    issues as never,
    comments as never,
    events as never,
    bus,
    start,
    lookup,
    new SilentLogger(),
  );
  return { runs, service, start, bus, lookup, issues, issueUpdates, getIssue: () => issue, setIssue: (next: IssueRecord) => { issue = next; } };
}

const REQUEST = {
  ruleId: RULE_ID,
  step: 'audit',
  workflowId: WORKFLOW_ID,
  workflowVersion: 2,
  args: { strict: true },
  verdicts: ['pass', 'reject'],
  phase: 'gate' as const,
  comment: 'always' as const,
};

describe('BoardWorkflowRunService', () => {
  test('schedules a workflow with issue snapshot + args and blocks dispatch while the gate runs', async () => {
    const h = harness();
    const started = await h.service.schedule({
      orgId: ORG,
      issue: h.getIssue(),
      board: { id: 'board-1', name: 'Board' },
      requests: [REQUEST],
      sourceToken: 'src',
    });
    expect(started).toHaveLength(1);
    expect(started[0]).toMatchObject({
      step: 'audit',
      phase: 'gate',
      status: 'running',
      workflowVersionId: VERSION_ID,
      workflowVersion: 2,
      workflowName: 'Audit',
      runId: RUN_ID,
    });
    expect(h.start.starts[0]).toMatchObject({
      origin: 'board_rule',
      workflowVersionId: VERSION_ID,
      idempotencyKey: `src:${RULE_ID}:audit`,
      confirm: true,
    });
    expect(h.start.starts[0]?.inputs).toMatchObject({
      issue: { id: 'issue-1', statusKey: 'review', title: 'Fix' },
      args: { strict: true },
    });
    expect(await h.service.hasActiveGate(ORG, 'issue-1')).toBe(true);
    expect(await h.service.gateBlockReason(ORG, h.getIssue())).toBe(
      'workflow gate audit is still running in review; wait for it to settle before dispatching',
    );
  });

  test('settles idempotently, extracts verdict and emits once', async () => {
    const h = harness();
    const emitted: IssueWorkflowRun[] = [];
    h.bus.subscribe((_orgId, run) => emitted.push(run));
    await h.service.schedule({
      orgId: ORG,
      issue: h.getIssue(),
      board: { id: 'board-1', name: 'Board' },
      requests: [REQUEST],
      sourceToken: 'src',
    });
    h.start.finish('completed', { verdict: 'pass', summary: 'ok' });
    const settled = await h.service.handleRunSettled({
      orgId: ORG,
      runId: RUN_ID,
      run: h.start.runs.get(RUN_ID) as WorkflowRun,
    });
    expect(settled).toMatchObject({
      status: 'completed',
      outcome: 'completed',
      verdict: 'pass',
      result: { verdict: 'pass', summary: 'ok' },
    });
    expect(emitted).toHaveLength(1);
    expect(
      await h.service.handleRunSettled({
        orgId: ORG,
        runId: RUN_ID,
        run: h.start.runs.get(RUN_ID) as WorkflowRun,
      }),
    ).toBeUndefined();
    expect(h.runs.rows.size).toBe(1);
  });

  test('fails the settlement when a declared verdict is missing or not allowed', async () => {
    const h = harness();
    await h.service.schedule({
      orgId: ORG,
      issue: h.getIssue(),
      board: { id: 'board-1', name: 'Board' },
      requests: [REQUEST],
    });
    h.start.finish('completed', { verdict: 'other' });
    const settled = await h.service.handleRunSettled({
      orgId: ORG,
      runId: RUN_ID,
      run: h.start.runs.get(RUN_ID) as WorkflowRun,
    });
    expect(settled?.outcome).toBe('failed');
    expect(settled?.error).toContain('not one of pass, reject');
  });

  test('cancels an active gate on move, marks stale rows handled and asks runtime to cancel', async () => {
    const h = harness();
    await h.service.schedule({
      orgId: ORG,
      issue: h.getIssue(),
      board: { id: 'board-1', name: 'Board' },
      requests: [REQUEST],
    });
    await h.service.cancelForIssue(ORG, 'issue-1', {
      phase: 'gate',
      reason: 'card moved from review to done',
      discard: true,
    });
    const row = await h.runs.findById(ORG, [...h.runs.rows.values()][0]!.id);
    expect(row).toMatchObject({
      status: 'cancelled',
      outcome: 'cancelled',
      error: 'workflow cancelled: card moved from review to done',
    });
    expect(row?.handledAt).not.toBeNull();
    expect(h.start.cancels).toEqual([
      { runId: RUN_ID, reason: 'card moved from review to done' },
    ]);
  });

  test('reconciles running rows against the durable workflow runtime after restart', async () => {
    const h = harness();
    await h.service.schedule({
      orgId: ORG,
      issue: h.getIssue(),
      board: { id: 'board-1', name: 'Board' },
      requests: [REQUEST],
    });
    h.start.finish('completed', { verdict: 'pass' });
    const reconciled = await h.service.reconcileRunning(ORG);
    expect(reconciled).toHaveLength(1);
    expect(reconciled[0]?.outcome).toBe('completed');
  });

  test('fails closed with a failed row when the workflow is not published', async () => {
    const h = harness({ unpublished: true });
    const started = await h.service.schedule({
      orgId: ORG,
      issue: h.getIssue(),
      board: { id: 'board-1', name: 'Board' },
      requests: [REQUEST],
    });
    expect(started).toHaveLength(1);
    expect(started[0]?.outcome).toBe('failed');
    expect(started[0]?.error).toContain('version 2 is not published');
    expect(h.start.starts).toHaveLength(0);
  });

  test('card start builds inputs with the issue snapshot and returns the workflow run', async () => {
    const h = harness();
    const result = await h.service.startCard({
      orgId: ORG,
      issue: h.getIssue(),
      workflowVersionId: VERSION_ID,
      workflowVersion: 2,
      workflowName: 'Audit',
      initiator: null,
      body: {
        workflowId: WORKFLOW_ID,
        inputs: { topic: 'x' },
        comment: 'always',
        idempotencyKey: 'card-key',
        confirm: true,
      },
    });
    expect(result.run.id).toBe(RUN_ID);
    expect(h.start.starts[0]).toMatchObject({
      origin: 'issue',
      idempotencyKey: 'card-key',
      inputs: { topic: 'x', issue: { id: 'issue-1' } },
      originRef: { issueId: 'issue-1', boardId: 'board-1' },
      confirm: true,
    });
    expect(result.issueRun).toMatchObject({ step: 'card', ruleId: null, phase: 'effect' });
  });

  test('card start omits confirm when the caller did not send one', async () => {
    const h = harness();
    await h.service.startCard({
      orgId: ORG,
      issue: h.getIssue(),
      workflowVersionId: VERSION_ID,
      workflowVersion: 2,
      workflowName: 'Audit',
      initiator: null,
      body: {
        workflowId: WORKFLOW_ID,
        inputs: {},
        comment: 'always',
        idempotencyKey: 'card-key-unconfirmed',
      },
    });
    expect('confirm' in (h.start.starts[0] ?? {})).toBe(false);
  });
});

