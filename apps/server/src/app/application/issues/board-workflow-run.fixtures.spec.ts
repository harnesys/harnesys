import { Logger } from '@harnesys/brix';
import type {
  WorkflowCapabilities,
  WorkflowRun,
  WorkflowRunStatus,
  WorkflowSpec,
} from '@harnesys/contracts';
import type { IssueRecord } from '../../domain/issue/issue.ts';
import {
  type PublishedWorkflowVersion,
  type ResolvePublishedWorkflowInput,
  type WorkflowBoardStartInput,
  WorkflowBoardStartPort,
  type WorkflowBoardStartResult,
  WorkflowDefinitionLookupPort,
} from '../../domain/issue/workflow-board.port.ts';
import { IssueWorkflowRunMemoryAdapter } from '../../infra/issues/issue-workflow-run-memory.adapter.ts';
import { BoardWorkflowRunService } from './board-workflow-run.service.ts';
import { BoardWorkflowSettleBus } from './board-workflow-settle-bus.ts';

export const ORG = 'org-1';
export const NOW = '2026-12-03T00:00:00.000Z';
export const RULE_ID = '11111111-1111-4111-8111-111111111111';
export const WORKFLOW_ID = '99999999-9999-4999-8999-999999999999';
export const VERSION_ID = '88888888-8888-4888-8888-888888888888';
export const RUN_ID = '77777777-7777-4777-8777-777777777777';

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
    archivedAt: parts.archivedAt ?? null,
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
    spec: {
      schemaVersion: 1,
      meta: { name: 'Audit', tags: [] },
      inputs: {},
      outputs: {},
      phases: [],
      graph: { nodes: [], edges: [] },
    } as WorkflowSpec,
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
  return status === 'completed' ||
    status === 'failed' ||
    status === 'cancelled' ||
    status === 'timeout'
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
  return {
    runs,
    service,
    start,
    bus,
    lookup,
    issues,
    issueUpdates,
    getIssue: () => issue,
    setIssue: (next: IssueRecord) => {
      issue = next;
    },
  };
}

export const REQUEST = {
  ruleId: RULE_ID,
  step: 'audit',
  workflowId: WORKFLOW_ID,
  workflowVersion: 2,
  args: { strict: true },
  verdicts: ['pass', 'reject'],
  phase: 'gate' as const,
  comment: 'always' as const,
};
