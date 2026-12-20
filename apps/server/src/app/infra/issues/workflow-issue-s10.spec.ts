import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type {
  WorkflowCapabilities,
  WorkflowSpec,
} from '@harnesys/contracts';
import { BoardWorkflowRunService } from '../../application/issues/board-workflow-run.service.ts';
import { BoardWorkflowRunSettlementHandler } from '../../application/issues/board-workflow-run-settlement-handler.ts';
import { BoardWorkflowSettleBus } from '../../application/issues/board-workflow-settle-bus.ts';
import { agentState } from '../../application/workflows/runs/workflow-runtime.fakes.ts';
import {
  AGENT_ID,
  endNode,
  edge,
  makeSpec,
  startNode,
} from '../../application/workflows/runs/workflow-spec.fixtures.ts';
import { createRuntimeHarness } from '../../application/workflows/runs/workflow-runtime.fixture.ts';
import type { IssueRecord } from '../../domain/issue/issue.ts';
import {
  type PublishedWorkflowVersion,
  WorkflowDefinitionLookupPort,
} from '../../domain/issue/workflow-board.port.ts';
import {
  bindOrgTransactions,
  unbindOrgTransactions,
} from '../../domain/persistence/transaction-context.ts';
import { RecordingLogger } from '../persistence/sqlite/persistence-session.fixture.ts';
import { SqlitePersistenceProvider } from '../persistence/sqlite/sqlite-persistence-provider.ts';
import { OrgTransactionStore } from '../persistence/transaction/org-transaction.store.ts';
import { createTestLayout } from './board-repository.test-layout.ts';
import { IssueWorkflowRunRepositoryAdapter } from './issue-workflow-run-repository.adapter.ts';
import { WorkflowBoardStartAdapter } from './workflow-board-start.adapter.ts';
import { WORKFLOW_ID, WORKFLOW_VERSION_ID } from './workflow-issue-s10.fixtures.ts';
import { WorkflowRunSettlementHookAdapter } from './workflow-run-settlement-hook.adapter.ts';

const ORG_ID = 'org-1';
const NOW = '2026-01-01T00:00:00.000Z';

function issueRecord(): IssueRecord {
  return {
    id: 'issue-1',
    orgId: ORG_ID,
    boardId: 'board-1',
    title: 'Fix the bug',
    description: 'Details',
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
  };
}

function s10Spec(): WorkflowSpec {
  return makeSpec({
    name: 'Issue audit pipeline',
    inputs: {
      type: 'object',
      properties: {
        issue: { type: 'object' },
        args: { type: 'object' },
        verdict: { type: 'string' },
      },
      required: ['issue'],
    },
    outputs: {
      type: 'object',
      properties: {
        verdict: { type: 'string' },
        summary: { type: 'string' },
      },
      required: ['verdict', 'summary'],
    },
    nodes: [
      startNode(),
      {
        id: 'agent',
        type: 'agent',
        agentId: AGENT_ID,
        prompt: 'Inspect {{ inputs.issue.title }}',
      },
      {
        id: 'decide',
        type: 'transform',
        code: [
          "const args = inputs.args || {};",
          "const verdict = args.verdict || inputs.verdict || 'pass';",
          "const issue = inputs.issue || {};",
          "return { verdict: verdict, summary: String(issue.title || '') };",
        ].join(' '),
      },
      endNode('end', {
        verdict: '{{ steps.decide.output.verdict }}',
        summary: '{{ steps.decide.output.summary }}',
      }),
    ],
    edges: [edge('start', 'agent'), edge('agent', 'decide'), edge('decide', 'end')],
  });
}

class StaticLookup extends WorkflowDefinitionLookupPort {
  constructor(readonly versionId: string) {
    super();
  }

  async resolvePublished(): Promise<PublishedWorkflowVersion | undefined> {
    return {
      workflowId: WORKFLOW_ID,
      versionId: this.versionId,
      versionNumber: 1,
      slug: 'issue-audit',
      name: 'Issue audit',
      tags: [],
      spec: s10Spec(),
      outputSchema: {},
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
}

describe('S10 end-to-end: board rule/card -> SR-RUN adapter -> settlement hook', () => {
  let home: string;
  let provider: SqlitePersistenceProvider;
  let runs: IssueWorkflowRunRepositoryAdapter;

  beforeEach(async () => {
    home = mkdtempSync(join(tmpdir(), 'harnesys-issue-workflow-s10-'));
    const layout = createTestLayout(home);
    layout.ensureOrgDir(ORG_ID);
    provider = new SqlitePersistenceProvider(layout);
    bindOrgTransactions(new OrgTransactionStore(provider, new RecordingLogger()));
    await provider.openOrg(ORG_ID);
    runs = new IssueWorkflowRunRepositoryAdapter(provider);
  });

  afterEach(() => {
    unbindOrgTransactions();
    rmSync(home, { recursive: true, force: true });
  });

  async function harness() {
    const runtime = createRuntimeHarness();
    runtime.agents.add(runtime.orgId, AGENT_ID, 'Worker');
    runtime.agentSteps.onStart = (request) =>
      agentState('completed', {
        threadId: `thread-${request.workflowRunId}`,
        runId: `run-${request.workflowRunId}`,
        output: { ok: true },
      });
    const version = runtime.registerWorkflow(WORKFLOW_ID, s10Spec(), {
      versionId: WORKFLOW_VERSION_ID,
      versionNumber: 1,
    });
    const startPort = new WorkflowBoardStartAdapter(
      runtime.launcher,
      runtime.runs,
      runtime.controlRun,
    );
    const issue = issueRecord();
    const issues = {
      findById: async (_orgId: string, id: string) => (id === issue.id ? issue : undefined),
      update: async (_orgId: string, _id: string, patch: Partial<IssueRecord>) => {
        Object.assign(issue, patch);
        return issue;
      },
    };
    const bus = new BoardWorkflowSettleBus();
    const comments = {
      insert: async (rec: { id: string; body: string; issueId: string }) => ({
        ...rec,
        authorType: 'agent',
        authorAgentId: null,
        authorActorId: null,
        createdAt: NOW,
      }),
    };
    const events = { emit: () => {} };
    const service = new BoardWorkflowRunService(
      runs,
      issues as never,
      comments as never,
      events as never,
      bus,
      startPort,
      new StaticLookup(version.versionId),
      new RecordingLogger() as never,
    );
    const handler = new BoardWorkflowRunSettlementHandler(
      runs,
      issues as never,
      comments as never,
      events as never,
      bus,
      new RecordingLogger() as never,
    );
    const hook = new WorkflowRunSettlementHookAdapter(runtime.runs, handler);
    const original = runtime.settlementHook.onRunSettled.bind(runtime.settlementHook);
    runtime.settlementHook.onRunSettled = async (event) => {
      await original(event);
      await hook.onRunSettled(event);
    };
    return { runtime, service, hook, issue, bus };
  }

  test('board rule run is implicitly confirmed and starts and settles a preflight-confirmed workflow', async () => {
    const h = await harness();
    const started = await h.service.schedule({
      orgId: ORG_ID,
      issue: h.issue,
      board: { id: 'board-1', name: 'Board' },
      requests: [
        {
          ruleId: 'rule-1',
          step: 'audit',
          workflowId: WORKFLOW_ID,
          workflowVersion: 1,
          args: { verdict: 'pass' },
          verdicts: ['pass', 'reject'],
          phase: 'gate',
          comment: 'always',
        },
      ],
      sourceToken: 's10-rule',
    });
    expect(started).toHaveLength(1);
    expect(started[0]).toMatchObject({
      ruleId: 'rule-1',
      step: 'audit',
      workflowId: WORKFLOW_ID,
      phase: 'gate',
      status: 'running',
      outcome: null,
    });
    const run = await h.runtime.runs.findByIdempotencyKey(
      ORG_ID,
      's10-rule:rule-1:audit',
    );
    expect(run).toMatchObject({ origin: 'board_rule' });
    await h.runtime.driveUntil(
      async () => (await h.runtime.run(run!.id)).status === 'completed',
    );
    await h.runtime.driveUntil(
      async () => (await runs.findByRunId(ORG_ID, run!.id))?.status === 'completed',
    );
    const settled = await runs.findByRunId(ORG_ID, run!.id);
    expect(settled).toMatchObject({
      ruleId: 'rule-1',
      step: 'audit',
      workflowId: WORKFLOW_ID,
      phase: 'gate',
      status: 'completed',
      outcome: 'completed',
      verdict: 'pass',
      result: { verdict: 'pass', summary: 'Fix the bug' },
    });
    expect(await h.service.hasActiveGate(ORG_ID, 'issue-1')).toBe(false);
  });

  test('board rule run with workflows disabled fails with policy_denied and records the error on the card', async () => {
    const h = await harness();
    h.runtime.settings.set({ workflowsEnabled: false });
    const started = await h.service.schedule({
      orgId: ORG_ID,
      issue: h.issue,
      board: { id: 'board-1', name: 'Board' },
      requests: [
        {
          ruleId: 'rule-1',
          step: 'audit',
          workflowId: WORKFLOW_ID,
          workflowVersion: 1,
          args: { verdict: 'pass' },
          verdicts: ['pass', 'reject'],
          phase: 'gate',
          comment: 'always',
        },
      ],
      sourceToken: 's10-rule-disabled',
    });
    expect(started).toHaveLength(1);
    expect(started[0]).toMatchObject({
      ruleId: 'rule-1',
      step: 'audit',
      workflowId: WORKFLOW_ID,
      status: 'failed',
      outcome: 'failed',
    });
    expect(started[0]?.error).toContain('policy_denied');
    expect(started[0]?.error).toContain('workflows are disabled');
    expect(
      await h.runtime.runs.findByIdempotencyKey(ORG_ID, 's10-rule-disabled:rule-1:audit'),
    ).toBeUndefined();
    expect(await h.service.hasActiveGate(ORG_ID, 'issue-1')).toBe(false);
    const rows = await runs.listByIssue(ORG_ID, 'issue-1');
    expect(rows).toHaveLength(1);
    expect(rows[0]?.error).toContain('policy_denied');
  });

  test('card start without confirm rejects with confirmation_required and does not launch a run', async () => {
    const h = await harness();
    await expect(
      h.service.startCard({
        orgId: ORG_ID,
        issue: h.issue,
        workflowVersionId: WORKFLOW_VERSION_ID,
        workflowVersion: 1,
        workflowName: 'Issue audit',
        initiator: null,
        body: {
          workflowId: WORKFLOW_ID,
          inputs: { args: { verdict: 'pass' } },
          comment: 'always',
          idempotencyKey: 's10-card-unconfirmed',
        },
      }),
    ).rejects.toMatchObject({ errorCode: 'confirmation_required', status: 409 });
    expect(await runs.listByIssue(ORG_ID, 'issue-1')).toHaveLength(0);
  });

  test('card start launches a real SR-RUN run with issue snapshot + inputs and settles it', async () => {
    const h = await harness();
    const started = await h.service.startCard({
      orgId: ORG_ID,
      issue: h.issue,
      workflowVersionId: WORKFLOW_VERSION_ID,
      workflowVersion: 1,
      workflowName: 'Issue audit',
      initiator: null,
      body: {
        workflowId: WORKFLOW_ID,
        inputs: { args: { verdict: 'pass' } },
        comment: 'always',
        idempotencyKey: 's10-card-key',
        confirm: true,
      },
    });
    await h.runtime.driveUntil(
      async () => (await h.runtime.run(started.run.id)).status === 'completed',
    );
    const settled = await runs.findByRunId(ORG_ID, started.run.id);
    expect(settled).toMatchObject({
      step: 'card',
      ruleId: null,
      phase: 'effect',
      status: 'completed',
      outcome: 'completed',
      verdict: 'pass',
      result: { verdict: 'pass', summary: 'Fix the bug' },
    });
  });
});
