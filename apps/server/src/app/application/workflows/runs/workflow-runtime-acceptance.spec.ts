import { describe, expect, test } from 'bun:test';
import { agentState } from './workflow-runtime.fakes.ts';
import { createRuntimeHarness } from './workflow-runtime.fixture.ts';
import {
  AGENT_ID,
  edge,
  endNode,
  makeSpec,
  startNode,
  WORKFLOW_ID,
} from './workflow-spec.fixtures.ts';

describe('workflow runtime agent permission asks and script stdin', () => {
  test('agent permission asks fail fast with permission_denied and route to the error edge', async () => {
    const h = createRuntimeHarness();
    h.agents.add(h.orgId, AGENT_ID, 'Researcher');
    h.agentSteps.onStart = (request) =>
      agentState('needs_input', {
        threadId: `thread-${request.workflowRunId}`,
        runId: `run-${request.workflowRunId}`,
        interrupt: {
          askId: 'perm/1',
          source: 'permission',
          reason: 'allow read /etc/hostname?',
          tool: {
            name: 'read_file',
            input: { path: '/etc/hostname' },
            toolCallId: 'call-1',
            operation: 'tool:read_file',
            subject: { file: { path: '/etc/hostname', action: 'read' } },
          },
        },
      });
    const spec = makeSpec({
      inputs: { type: 'object' },
      nodes: [
        startNode(),
        {
          id: 'work',
          type: 'agent',
          agentId: AGENT_ID,
          prompt: 'Read outside root',
          onError: 'error-edge',
        },
        endNode('ok', { route: 'ok' }),
        endNode('denied', { route: 'denied' }),
      ],
      edges: [
        edge('start', 'work'),
        { id: 'e-ok', from: 'work', fromHandle: 'out', to: 'ok' },
        { id: 'e-err', from: 'work', fromHandle: 'error', to: 'denied' },
      ],
    });
    h.registerWorkflow(WORKFLOW_ID, spec);
    const run = await h.start(WORKFLOW_ID, {});
    await h.driveUntil(
      async () =>
        (await h.run(run.id)).status !== 'queued' && (await h.run(run.id)).status !== 'running',
    );
    const settled = await h.run(run.id);
    expect(settled.status).toBe('completed');
    expect(settled.outputs).toEqual({ route: 'denied' });
    const step = await h.step(run.id, 'root/agent:work');
    expect(step.status).toBe('failed');
    expect(step.error).toMatchObject({
      code: 'permission_denied',
      details: {
        askId: 'perm/1',
        interruptSource: 'permission',
        tool: { name: 'read_file', operation: 'tool:read_file' },
      },
    });
    expect(step.error?.message).toContain('/etc/hostname');
    expect(step.error?.message).toContain('node.permissions.allow');
    expect(h.agentSteps.cancels).toHaveLength(1);
  });

  test('script step passes custom rendered input as stdin and validates it', async () => {
    const h = createRuntimeHarness();
    const spec = makeSpec({
      inputs: { type: 'object', properties: { name: { type: 'string' } }, required: ['name'] },
      nodes: [
        startNode(),
        {
          id: 'check',
          type: 'script',
          command: 'cat',
          shell: 'bash',
          timeoutS: 30,
          input: { greeting: 'hello {{ inputs.name }}' },
          inputSchema: {
            type: 'object',
            properties: { greeting: { type: 'string' } },
            required: ['greeting'],
          },
        },
        endNode('end', { out: '{{ steps.check.output.echoed }}' }),
      ],
      edges: [edge('start', 'check'), edge('check', 'end')],
    });
    h.registerWorkflow(WORKFLOW_ID, spec);
    const run = await h.start(WORKFLOW_ID, { name: 'world' });
    await h.driveUntil(async () => (await h.run(run.id)).status === 'completed');
    expect((await h.run(run.id)).outputs).toEqual({ out: { greeting: 'hello world' } });
    expect(JSON.parse(h.scripts.executes[0]?.stdin ?? '{}')).toEqual({
      greeting: 'hello world',
    });
  });

  test('loop until reports step_not_executed for a step without output instead of a sandbox TypeError', async () => {
    const h = createRuntimeHarness();
    const body = makeSpec({
      nodes: [
        startNode(),
        {
          id: 'probe',
          type: 'transform',
          code: 'return { ok: true };',
          when: 'iteration === 999',
        },
        endNode('end'),
      ],
      edges: [edge('start', 'probe'), edge('probe', 'end')],
    });
    const spec = makeSpec({
      inputs: { type: 'object' },
      nodes: [
        startNode(),
        {
          id: 'loop',
          type: 'loop',
          body: body.graph,
          until: 'steps.probe.output.ok === true',
          maxIterations: 3,
          errorMode: 'fail-fast',
        },
        endNode('done'),
      ],
      edges: [
        edge('start', 'loop'),
        edge('loop', 'done', 'done', 'e-done'),
        edge('loop', 'done', 'exhausted', 'e-exhausted'),
      ],
    });
    h.registerWorkflow(WORKFLOW_ID, spec);
    const run = await h.start(WORKFLOW_ID, {});
    await h.driveUntil(
      async () =>
        (await h.run(run.id)).status !== 'queued' && (await h.run(run.id)).status !== 'running',
    );
    const settled = await h.run(run.id);
    expect(settled.status).toBe('failed');
    expect(settled.error).toMatchObject({
      code: 'step_not_executed',
      details: { stepId: 'probe', stepStatus: 'skipped' },
    });
  });

  test('transform code referencing a skipped step reports step_not_executed', async () => {
    const h = createRuntimeHarness();
    const spec = makeSpec({
      inputs: { type: 'object' },
      nodes: [
        startNode(),
        {
          id: 'probe',
          type: 'transform',
          code: 'return { ok: true };',
          when: 'false',
        },
        {
          id: 'read',
          type: 'transform',
          code: 'return { ok: ctx.steps.probe.output.ok };',
        },
        endNode(),
      ],
      edges: [edge('start', 'probe'), edge('probe', 'read'), edge('read', 'end')],
    });
    h.registerWorkflow(WORKFLOW_ID, spec);
    const run = await h.start(WORKFLOW_ID, {});
    await h.driveUntil(async () => (await h.run(run.id)).status === 'failed');
    const settled = await h.run(run.id);
    expect(settled.error).toMatchObject({
      code: 'step_not_executed',
      details: { stepId: 'probe', stepStatus: 'skipped' },
    });
  });

  test('node budget is enforced after the agent call and records spent usage', async () => {
    const h = createRuntimeHarness();
    h.agents.add(h.orgId, AGENT_ID, 'Worker');
    h.agentSteps.onStart = (request) =>
      agentState('completed', {
        threadId: `thread-${request.workflowRunId}`,
        runId: `run-${request.workflowRunId}`,
        output: { ok: true },
        usage: {
          modelCalls: 1,
          inputTokens: 3000,
          outputTokens: 820,
          cacheReadTokens: 0,
          cacheWriteTokens: 0,
          costUsd: 0.001,
        },
      });
    const spec = makeSpec({
      inputs: { type: 'object' },
      nodes: [
        startNode(),
        {
          id: 'work',
          type: 'agent',
          agentId: AGENT_ID,
          prompt: 'do work',
          budget: { maxTokens: 1, onExhaustion: 'error' },
          retry: { maxAttempts: 3, backoffMs: 0, backoffMultiplier: 1 },
        },
        endNode(),
      ],
      edges: [edge('start', 'work'), edge('work', 'end')],
    });
    h.registerWorkflow(WORKFLOW_ID, spec);
    const run = await h.start(WORKFLOW_ID, {});
    await h.driveUntil(async () => (await h.run(run.id)).status === 'failed');
    const settled = await h.run(run.id);
    expect(settled.status).toBe('failed');
    expect(settled.stopReason).toBe('budget-exhausted');
    expect(settled.error).toMatchObject({
      code: 'budget_max_tokens',
      details: { scope: 'node', nodeId: 'work', maxTokens: 1, usageTokens: 3820 },
    });
    expect(settled.usage.tokens).toBe(3820);
    const step = await h.step(run.id, 'root/agent:work');
    expect(step.status).toBe('failed');
    expect(await h.steps.listAttempts(step.id)).toHaveLength(1);
  });
});
