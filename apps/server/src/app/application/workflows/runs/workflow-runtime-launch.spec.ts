import { describe, expect, test } from 'bun:test';
import type { WorkflowNode } from '@harnesys/contracts';
import type {
  WorkflowAttemptRecord,
  WorkflowStepRecord,
} from '../../../domain/workflow/run/workflow-run.ts';
import { createAttemptContext } from './workflow-attempt-context.ts';
import { WorkflowExecutionSession } from './workflow-execution.session.ts';
import { agentState } from './workflow-runtime.fakes.ts';
import { createRuntimeHarness } from './workflow-runtime.fixture.ts';
import { executeScriptAttempt } from './workflow-script.handler.ts';
import {
  AGENT_ID,
  edge,
  endNode,
  makeSpec,
  startNode,
  WORKFLOW_ID,
} from './workflow-spec.fixtures.ts';

describe('workflow runtime launch and policy', () => {
  test('harness env overrides node env for reserved HARNESYS_* keys', async () => {
    const h = createRuntimeHarness();
    h.registerWorkflow(
      WORKFLOW_ID,
      makeSpec({
        inputs: { type: 'object' },
        nodes: [startNode(), endNode()],
        edges: [edge('start', 'end')],
      }),
    );
    const run = await h.start(WORKFLOW_ID, {});
    const node: WorkflowNode = {
      id: 'check',
      type: 'script',
      command: 'echo',
      shell: 'bash',
      timeoutS: 30,
      env: {
        HARNESYS_WORKFLOW_RUN_ID: 'spoofed-run-id',
        HARNESYS_WORKFLOW_ORG_ID: 'spoofed-org-id',
        CUSTOM_FLAG: 'on',
      },
    };
    const runRecord = await h.run(run.id);
    const loaded = await h.plans.loadSpec(runRecord);
    const now = new Date(h.clock.nowMs()).toISOString();
    const stepId = crypto.randomUUID();
    const step: WorkflowStepRecord = {
      id: stepId,
      runId: runRecord.id,
      pathKey: 'root/script:check',
      nodeId: 'check',
      nodeType: 'script',
      status: 'running',
      currentAttempt: 2,
      inputHash: 'hash',
      input: {},
      artifactRefs: [],
      error: null,
      startedAt: now,
      settledAt: null,
    };
    const attempt: WorkflowAttemptRecord = {
      id: crypto.randomUUID(),
      stepId,
      attempt: 2,
      status: 'running',
      error: null,
      stallReason: null,
      childRunId: null,
      childThreadId: null,
      childWorkflowRunId: null,
      scriptRunId: null,
      humanTaskId: null,
      idempotencyKey: null,
      costUsd: 0,
      tokens: 0,
      cacheReadTokens: 0,
      cacheWriteTokens: 0,
      startedAt: now,
      settledAt: null,
      durationMs: null,
    };
    const session = new WorkflowExecutionSession(
      runRecord,
      loaded.spec,
      loaded.plan,
      await h.settings.load(),
      h.runs,
      h.steps,
      h.events,
      h.clock,
      await h.steps.listByRun(runRecord.id),
    );
    const ctx = createAttemptContext({
      session,
      node,
      graph: loaded.plan.graph,
      scopePrefix: 'root',
      pathKey: 'root/script:check',
      step,
      attempt,
      input: {},
      expressionContext: { inputs: {}, steps: {} },
      hasErrorEdge: false,
    });
    const outcome = await executeScriptAttempt(ctx, {
      executor: h.scripts,
      secrets: h.secrets,
    });
    expect(outcome.kind).toBe('ok');
    expect(h.scripts.executes[0]?.env).toMatchObject({
      HARNESYS_WORKFLOW_ORG_ID: h.orgId,
      HARNESYS_WORKFLOW_RUN_ID: run.id,
      HARNESYS_WORKFLOW_STEP_PATH: 'root/script:check',
      HARNESYS_WORKFLOW_ATTEMPT: '2',
      CUSTOM_FLAG: 'on',
    });
  });

  test('workflowsEnabled=false rejects new runs with policy_denied while existing runs continue', async () => {
    const h = createRuntimeHarness();
    h.registerWorkflow(
      WORKFLOW_ID,
      makeSpec({
        inputs: { type: 'object' },
        nodes: [startNode(), endNode()],
        edges: [edge('start', 'end')],
      }),
    );
    const existing = await h.start(WORKFLOW_ID, {}, { idempotencyKey: 'before-disable' });
    h.settings.set({ workflowsEnabled: false });
    await expect(h.start(WORKFLOW_ID, {})).rejects.toMatchObject({
      errorCode: 'policy_denied',
      status: 403,
    });
    const replayed = await h.start(WORKFLOW_ID, {}, { idempotencyKey: 'before-disable' });
    expect(replayed.id).toBe(existing.id);
    await h.driveUntil(async () => (await h.run(existing.id)).status === 'completed');
    expect((await h.listRuns.execute({ orgId: h.orgId, query: { limit: 50 } })).items).toHaveLength(
      1,
    );
  });

  test('confirmationRequired rejects unconfirmed starts with confirmation_required before inserting runs', async () => {
    const h = createRuntimeHarness();
    h.agents.add(h.orgId, AGENT_ID, 'Worker');
    h.agentSteps.onStart = (request) =>
      agentState('completed', {
        threadId: `thread-${request.workflowRunId}`,
        runId: `run-${request.workflowRunId}`,
        output: { ok: true },
      });
    h.registerWorkflow(
      WORKFLOW_ID,
      makeSpec({
        inputs: { type: 'object' },
        nodes: [
          startNode(),
          { id: 'work', type: 'agent', agentId: AGENT_ID, prompt: 'do work' },
          endNode(),
        ],
        edges: [edge('start', 'work'), edge('work', 'end')],
      }),
    );
    const principal = {
      kind: 'user' as const,
      userId: h.userId,
      capabilities: ['desk.write'],
      orgId: h.orgId,
      isHostAdmin: false,
    };
    await expect(h.start(WORKFLOW_ID, {}, { confirm: false })).rejects.toMatchObject({
      errorCode: 'confirmation_required',
      status: 409,
    });
    expect((await h.listRuns.execute({ orgId: h.orgId, query: { limit: 50 } })).items).toHaveLength(
      0,
    );
    for (const origin of ['ui', 'thread', 'api'] as const) {
      await expect(
        h.startRun.execute({
          orgId: h.orgId,
          body: { workflowId: WORKFLOW_ID, inputs: {}, origin },
          principal,
        }),
      ).rejects.toMatchObject({ errorCode: 'confirmation_required', status: 409 });
    }
    const started = await h.startRun.execute({
      orgId: h.orgId,
      body: { workflowId: WORKFLOW_ID, inputs: {}, confirm: true },
      principal,
    });
    expect(started.run.status).toBe('queued');
    await expect(
      h.startIssueRun.execute({
        orgId: h.orgId,
        context: { issueId: 'issue-1' },
        body: { workflowId: WORKFLOW_ID, inputs: {}, comment: 'always' },
        principal,
      }),
    ).rejects.toMatchObject({ errorCode: 'confirmation_required', status: 409 });
    const issueStarted = await h.startIssueRun.execute({
      orgId: h.orgId,
      context: { issueId: 'issue-1' },
      body: { workflowId: WORKFLOW_ID, inputs: {}, comment: 'always', confirm: true },
      principal,
    });
    expect(issueStarted.run.origin).toBe('issue');
  });

  test('records a thread event once for new thread-origin runs and skips replays/subflows', async () => {
    const h = createRuntimeHarness();
    h.registerWorkflow(
      WORKFLOW_ID,
      makeSpec({
        inputs: { type: 'object' },
        nodes: [startNode(), endNode()],
        edges: [edge('start', 'end')],
      }),
    );
    const threadId = crypto.randomUUID();
    const first = await h.start(
      WORKFLOW_ID,
      {},
      {
        origin: 'thread',
        originRef: { threadId, messageId: 'msg-1' },
        idempotencyKey: 'thread-key',
      },
    );
    expect(h.threadEvents.calls).toHaveLength(1);
    expect(h.threadEvents.calls[0]).toMatchObject({
      orgId: h.orgId,
      runId: first.id,
      workflowId: WORKFLOW_ID,
      workflowName: `Workflow ${WORKFLOW_ID}`,
      status: 'queued',
      origin: 'thread',
      originRef: { threadId, messageId: 'msg-1' },
    });
    const replay = await h.start(
      WORKFLOW_ID,
      {},
      {
        origin: 'thread',
        originRef: { threadId, messageId: 'msg-1' },
        idempotencyKey: 'thread-key',
      },
    );
    expect(replay.id).toBe(first.id);
    expect(h.threadEvents.calls).toHaveLength(1);

    await h.start(WORKFLOW_ID, {}, { origin: 'api' });
    expect(h.threadEvents.calls).toHaveLength(1);
    await h.start(
      WORKFLOW_ID,
      {},
      {
        origin: 'subflow',
        originRef: { threadId, parentRunId: first.id, parentStepPath: 'root/subflow:child' },
        parentRunId: first.id,
        parentStepPath: 'root/subflow:child',
      },
    );
    expect(h.threadEvents.calls).toHaveLength(1);
  });

  test('records a thread settle event once with the calling agent target', async () => {
    const h = createRuntimeHarness();
    h.registerWorkflow(
      WORKFLOW_ID,
      makeSpec({
        inputs: { type: 'object' },
        nodes: [startNode(), endNode()],
        edges: [edge('start', 'end')],
      }),
    );
    const threadId = crypto.randomUUID();
    const agentId = crypto.randomUUID();
    const run = await h.start(
      WORKFLOW_ID,
      {},
      {
        origin: 'thread',
        originRef: { threadId, agentId },
        idempotencyKey: 'thread-settle-key',
      },
    );
    await h.settlement.settle({
      orgId: h.orgId,
      runId: run.id,
      status: 'completed',
      outcome: 'completed',
    });
    await h.settlement.settle({
      orgId: h.orgId,
      runId: run.id,
      status: 'completed',
      outcome: 'completed',
    });
    expect(h.threadEvents.settledCalls).toHaveLength(1);
    expect(h.threadEvents.settledCalls[0]).toMatchObject({
      orgId: h.orgId,
      runId: run.id,
      workflowId: WORKFLOW_ID,
      status: 'completed',
      outcome: 'completed',
      origin: 'thread',
      originRef: { threadId, agentId },
    });
  });
});
