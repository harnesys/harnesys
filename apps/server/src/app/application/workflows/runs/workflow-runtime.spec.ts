import { describe, expect, test } from 'bun:test';
import type { WorkflowNode } from '@harnesys/contracts';
import {
  AGENT_ID,
  WORKFLOW_ID,
  edge,
  endNode,
  makeSpec,
  startNode,
} from './workflow-spec.fixtures.ts';
import { createRuntimeHarness } from './workflow-runtime.fixture.ts';
import { agentState } from './workflow-runtime.fakes.ts';
import { executeScriptAttempt } from './workflow-script.handler.ts';

describe('workflow runtime', () => {
  test('executes transform graph and settles with outputs and journal events', async () => {
    const h = createRuntimeHarness();
    const double: WorkflowNode = {
      id: 'double',
      type: 'transform',
      code: 'return { value: inputs.n * 2 };',
      inputSchema: { type: 'object' },
      outputSchema: {
        type: 'object',
        properties: { value: { type: 'number' } },
        required: ['value'],
      },
    };
    const spec = makeSpec({
      inputs: {
        type: 'object',
        properties: { n: { type: 'number' } },
        required: ['n'],
      },
      nodes: [startNode(), double, endNode('end', { value: '{{ steps.double.output.value }}' })],
      edges: [
        edge('start', 'double'),
        edge('double', 'end'),
      ],
    });
    h.registerWorkflow(WORKFLOW_ID, spec);
    const run = await h.start(WORKFLOW_ID, { n: 3 });
    expect(run.status).toBe('queued');
    await h.driveUntil(async () => (await h.run(run.id)).status === 'completed');
    const settled = await h.run(run.id);
    expect(settled.status).toBe('completed');
    expect(settled.outcome).toBe('completed');
    expect(settled.outputs).toEqual({ value: 6 });
    expect(settled.usage.steps).toBe(1);
    const step = await h.step(run.id, 'root/transform:double');
    expect(step.status).toBe('ok');
    expect(step.output).toEqual({ value: 6 });
    const attempts = await h.steps.listAttempts(step.id);
    expect(attempts).toHaveLength(1);
    expect(attempts[0]?.status).toBe('ok');
    const eventTypes = (await h.runEvents(run.id)).map((event) => event.type);
    expect(eventTypes).toContain('run.queued');
    expect(eventTypes).toContain('run.started');
    expect(eventTypes).toContain('step.started');
    expect(eventTypes).toContain('step.succeeded');
    expect(eventTypes).toContain('run.settled');
    expect(h.settlementHook.events).toHaveLength(1);
    expect(h.settlementHook.events[0]).toMatchObject({
      runId: run.id,
      workflowId: WORKFLOW_ID,
      status: 'completed',
      outcome: 'completed',
    });
  });

  test('rejects invalid inputs and deduplicates idempotency keys', async () => {
    const h = createRuntimeHarness();
    const spec = makeSpec({
      inputs: {
        type: 'object',
        properties: { n: { type: 'number' } },
        required: ['n'],
      },
      nodes: [startNode(), endNode()],
      edges: [edge('start', 'end')],
    });
    h.registerWorkflow(WORKFLOW_ID, spec);
    await expect(h.start(WORKFLOW_ID, {})).rejects.toThrow(/inputSchema/);
    const first = await h.start(WORKFLOW_ID, { n: 1 }, { idempotencyKey: 'idem-1' });
    const second = await h.start(WORKFLOW_ID, { n: 9 }, { idempotencyKey: 'idem-1' });
    expect(second.id).toBe(first.id);
    expect(second.inputs).toEqual({ n: 1 });
  });

  test('runs agent step through admission, validates output and aggregates usage', async () => {
    const h = createRuntimeHarness();
    h.agents.add(h.orgId, AGENT_ID, 'Researcher');
    h.agentSteps.onStart = (request) => ({
      ...agentState('completed', {
        threadId: `thread-${request.workflowRunId}`,
        runId: `run-${request.workflowRunId}`,
        output: { answer: `ok:${request.prompt}` },
        usage: {
          modelCalls: 1,
          inputTokens: 10,
          outputTokens: 5,
          cacheReadTokens: 2,
          cacheWriteTokens: 1,
          costUsd: 0.25,
        },
      }),
    });
    const agent: WorkflowNode = {
      id: 'research',
      type: 'agent',
      agentId: AGENT_ID,
      prompt: 'Research {{ inputs.topic }}',
      tools: ['read_file', 'shell'],
      permissions: { allow: ['fs.read'], deny: ['shell.exec'] },
      outputSchema: {
        type: 'object',
        properties: { answer: { type: 'string' } },
        required: ['answer'],
      },
    };
    const spec = makeSpec({
      inputs: {
        type: 'object',
        properties: { topic: { type: 'string' } },
        required: ['topic'],
      },
      nodes: [startNode(), agent, endNode('end', { answer: '{{ steps.research.output.answer }}' })],
      edges: [edge('start', 'research'), edge('research', 'end')],
    });
    h.registerWorkflow(WORKFLOW_ID, spec);
    const run = await h.start(WORKFLOW_ID, { topic: 'caching' });
    await h.driveUntil(async () => (await h.run(run.id)).status === 'completed');
    const settled = await h.run(run.id);
    expect(settled.status).toBe('completed');
    expect(settled.outputs).toEqual({ answer: 'ok:Research caching' });
    expect(settled.usage).toMatchObject({
      usd: 0.25,
      tokens: 15,
      steps: 1,
      agentCalls: 1,
      cacheReadTokens: 2,
      cacheWriteTokens: 1,
    });
    expect(h.admission.requests).toHaveLength(1);
    expect(h.admission.requests[0]).toMatchObject({
      workflowRunId: run.id,
      stepPathKey: 'root/agent:research',
      attempt: 1,
      retry: false,
    });
    expect(h.agentSteps.requests[0]?.capabilities).toEqual({ tools: ['read_file', 'shell'] });
    expect(h.agentSteps.requests[0]?.permissions).toEqual({
      'fs.read': 'allow',
      'shell.exec': 'deny',
    });
    const step = await h.step(run.id, 'root/agent:research');
    const attempts = await h.steps.listAttempts(step.id);
    expect(attempts[0]).toMatchObject({
      status: 'ok',
      costUsd: 0.25,
      tokens: 15,
      cacheReadTokens: 2,
      cacheWriteTokens: 1,
      childRunId: `run-${run.id}`,
      childThreadId: `thread-${run.id}`,
    });
    expect(h.audit.rows.some((row) => row.action === 'workflow.step.agent')).toBe(true);
  });

  test('script step validates workspace before an attempt and parses JSON stdout', async () => {
    const h = createRuntimeHarness();
    const script: WorkflowNode = {
      id: 'check',
      type: 'script',
      command: 'echo',
      shell: 'bash',
      timeoutS: 30,
      workspace: { kind: 'folder', path: '/tmp/work' },
    };
    const spec = makeSpec({
      inputs: { type: 'object' },
      nodes: [startNode(), script, endNode('end', { out: '{{ steps.check.output.echoed }}' })],
      edges: [edge('start', 'check'), edge('check', 'end')],
    });
    h.registerWorkflow(WORKFLOW_ID, spec);
    const run = await h.start(WORKFLOW_ID, {});
    await h.driveUntil(async () => (await h.run(run.id)).status === 'completed');
    const scriptOutput = (await h.run(run.id)).outputs as { out: { inputs: unknown; steps: unknown } };
    expect(scriptOutput.out.inputs).toEqual({});
    expect(h.scripts.executes).toHaveLength(1);
    const input = JSON.parse(h.scripts.executes[0]?.stdin ?? '{}') as { inputs: unknown };
    expect(input.inputs).toEqual({});
    expect(h.scripts.executes[0]?.env?.HARNESYS_WORKFLOW_RUN_ID).toBe(run.id);

    const h2 = createRuntimeHarness();
    h2.scripts.preflightResult = {
      ok: false,
      message: 'workspace unavailable: no source binding',
      details: { code: 'workspace_unavailable' },
    };
    h2.registerWorkflow(WORKFLOW_ID, spec);
    const failedRun = await h2.start(WORKFLOW_ID, {});
    await h2.driveUntil(async () => (await h2.run(failedRun.id)).status === 'failed');
    const failed = await h2.run(failedRun.id);
    expect(failed.status).toBe('failed');
    expect(failed.error?.code).toBe('workspace_unavailable');
    const step = await h2.step(failedRun.id, 'root/script:check');
    expect(step.status).toBe('failed');
    expect(await h2.steps.listAttempts(step.id)).toHaveLength(0);
  });

  test('foreach collects results in deterministic index order and handles empty route', async () => {
    const h = createRuntimeHarness();
    const body = makeSpec({
      nodes: [
        startNode(),
        { id: 'work', type: 'transform', code: 'return { id: item.id, label: item.name + "!" };' },
        endNode('end', { id: '{{ steps.work.output.id }}', label: '{{ steps.work.output.label }}' }),
      ],
      edges: [edge('start', 'work'), edge('work', 'end')],
    });
    const foreach: WorkflowNode = {
      id: 'each',
      type: 'foreach',
      items: 'inputs.items',
      itemKey: 'item.id',
      concurrency: 2,
      body: body.graph,
      maxItems: 4096,
      errorMode: 'fail-fast',
      streaming: false,
    };
    const spec = makeSpec({
      inputs: { type: 'object' },
      nodes: [
        startNode(),
        foreach,
        endNode('done', { items: '{{ steps.each.output }}' }),
        endNode('empty', { items: '{{ steps.each.output }}' }),
      ],
      edges: [
        edge('start', 'each'),
        edge('each', 'done', 'done'),
        edge('each', 'empty', 'empty'),
      ],
    });
    h.registerWorkflow(WORKFLOW_ID, spec);
    const run = await h.start(WORKFLOW_ID, {
      items: [
        { id: 3, name: 'c' },
        { id: 1, name: 'a' },
        { id: 2, name: 'b' },
      ],
    });
    await h.driveUntil(async () => (await h.run(run.id)).status === 'completed');
    expect((await h.run(run.id)).outputs).toEqual({
      items: [
        { id: 3, label: 'c!' },
        { id: 1, label: 'a!' },
        { id: 2, label: 'b!' },
      ],
    });
    const emptyRun = await h.start(WORKFLOW_ID, { items: [] });
    await h.driveUntil(async () => (await h.run(emptyRun.id)).status === 'completed');
    expect((await h.run(emptyRun.id)).outputs).toEqual({ items: [] });
  });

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
    const ctx = {
      session: {
        run,
        itemWorktreeFor: () => undefined,
      },
      node: {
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
      },
      pathKey: 'root/script:check',
      attempt: { attempt: 2 },
      input: {},
      expressionContext: { inputs: {}, steps: {} },
    } as unknown as Parameters<typeof executeScriptAttempt>[0];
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
    await h.start(WORKFLOW_ID, {}, {
      origin: 'subflow',
      originRef: { threadId, parentRunId: first.id, parentStepPath: 'root/subflow:child' },
      parentRunId: first.id,
      parentStepPath: 'root/subflow:child',
    });
    expect(h.threadEvents.calls).toHaveLength(1);
  });
});
