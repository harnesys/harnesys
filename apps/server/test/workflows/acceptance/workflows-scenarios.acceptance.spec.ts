import { afterAll, describe, expect, test } from 'bun:test';
import { validateWorkflowSpec } from 'harnesys';
import type { AuthSession, TestServer } from '../../harness/index.ts';
import {
  createPublishedWorkflow,
  createWorkflow,
  freshOrg,
  inputSpec,
  jsonRequest,
  startQaServer,
  waitForRunStatus,
} from '../helpers.ts';
import { FireTriggerUseCase } from '../../../src/app/application/addons/triggers/fire-trigger.use-case.ts';
import { TriggerInstanceRepositoryPort } from '../../../src/app/domain/addons/ports/trigger-instance-repository.port.ts';
import { ThreadRepositoryPort } from '../../../src/app/domain/thread/thread-repository.port.ts';

const server: TestServer = await startQaServer();
const ownerAuth: AuthSession = await server.login();
afterAll(async () => {
  await server.close();
});

function parallelAndScriptSpec(name: string, scriptCommand = "printf '{\"ok\":true}'"): Record<string, unknown> {
  const branch = (id: string, node: Record<string, unknown>, endOutput: Record<string, unknown>) => ({
    nodes: [
      { id: `${id}-start`, type: 'start' },
      node,
      { id: `${id}-end`, type: 'end', output: endOutput },
    ],
    edges: [
      { id: `${id}-s`, from: `${id}-start`, fromHandle: 'out', to: node.id as string },
      { id: `${id}-e`, from: node.id as string, fromHandle: 'out', to: `${id}-end` },
    ],
  });
  return {
    schemaVersion: 1,
    meta: { name },
    inputs: {
      type: 'object',
      properties: { files: { type: 'array', items: { type: 'string' } } },
      required: ['files'],
      additionalProperties: false,
    },
    outputs: {
      type: 'object',
      properties: {
        tags: { type: 'array' },
        scriptOk: { type: 'boolean' },
        total: { type: 'integer' },
      },
      required: ['tags', 'scriptOk', 'total'],
      additionalProperties: false,
    },
    phases: [],
    graph: {
      nodes: [
        { id: 'start', type: 'start' },
        {
          id: 'fan',
          type: 'parallel',
          errorMode: 'fail-fast',
          branches: [
            {
              id: 'left',
              graph: branch(
                'left',
                {
                  id: 'left-transform',
                  type: 'transform',
                  code: 'return { tag: "left", count: inputs.files.length };',
                },
                { tag: 'left', count: '{{ steps["left-transform"].output.count }}' },
              ),
            },
            {
              id: 'right',
              graph: branch(
                'right',
                {
                  id: 'right-script',
                  type: 'script',
                  command: scriptCommand,
                  shell: 'bash',
                  timeoutS: 30,
                },
                { tag: 'right', ok: '{{ steps["right-script"].output.ok }}' },
              ),
            },
          ],
        },
        {
          id: 'merge',
          type: 'transform',
          code: 'return { total: inputs.files.length, tags: Object.keys(steps.fan.output).sort() };',
        },
        {
          id: 'finish',
          type: 'transform',
          code: 'return { total: steps.merge.output.total, tags: steps.merge.output.tags, scriptOk: steps.fan.output.right.ok === true };',
        },
        { id: 'end', type: 'end', output: { tags: '{{ steps.finish.output.tags }}', scriptOk: '{{ steps.finish.output.scriptOk }}', total: '{{ steps.finish.output.total }}' } },
        { id: 'failed-end', type: 'end' },
      ],
      edges: [
        { id: 'e1', from: 'start', fromHandle: 'out', to: 'fan' },
        { id: 'e2', from: 'fan', fromHandle: 'done', to: 'merge' },
        { id: 'e3', from: 'fan', fromHandle: 'error', to: 'failed-end' },
        { id: 'e4', from: 'merge', fromHandle: 'out', to: 'finish' },
        { id: 'e5', from: 'finish', fromHandle: 'out', to: 'end' },
      ],
    },
  };
}

function loopExhaustedSpec(name: string): Record<string, unknown> {
  return {
    schemaVersion: 1,
    meta: { name },
    inputs: { type: 'object' },
    outputs: {
      type: 'object',
      properties: { rounds: { type: 'array' }, exhausted: { type: 'boolean' } },
      required: ['rounds', 'exhausted'],
      additionalProperties: false,
    },
    phases: [],
    graph: {
      nodes: [
        { id: 'start', type: 'start' },
        {
          id: 'attempt',
          type: 'loop',
          maxIterations: 2,
          errorMode: 'fail-fast',
          until: 'steps.sample.output.stable === true',
          body: {
            nodes: [
              { id: 'b-start', type: 'start' },
              {
                id: 'sample',
                type: 'transform',
                code: 'return { stable: false, iteration: iteration + 1 };',
              },
              { id: 'b-end', type: 'end', output: { iteration: '{{ steps.sample.output.iteration }}' } },
            ],
            edges: [
              { id: 'b1', from: 'b-start', fromHandle: 'out', to: 'sample' },
              { id: 'b2', from: 'sample', fromHandle: 'out', to: 'b-end' },
            ],
          },
        },
        {
          id: 'mark-done',
          type: 'transform',
          code: 'return { rounds: steps.attempt.output.iterations, exhausted: false };',
        },
        {
          id: 'mark-exhausted',
          type: 'transform',
          code: 'return { rounds: steps.attempt.output.iterations, exhausted: true };',
        },
        { id: 'done', type: 'end', output: { rounds: '{{ steps["mark-done"].output.rounds }}', exhausted: '{{ steps["mark-done"].output.exhausted }}' } },
        { id: 'exhausted', type: 'end', output: { rounds: '{{ steps["mark-exhausted"].output.rounds }}', exhausted: '{{ steps["mark-exhausted"].output.exhausted }}' } },
      ],
      edges: [
        { id: 'e1', from: 'start', fromHandle: 'out', to: 'attempt' },
        { id: 'e2', from: 'attempt', fromHandle: 'done', to: 'mark-done' },
        { id: 'e3', from: 'attempt', fromHandle: 'exhausted', to: 'mark-exhausted' },
        { id: 'e4', from: 'mark-done', fromHandle: 'out', to: 'done' },
        { id: 'e5', from: 'mark-exhausted', fromHandle: 'out', to: 'exhausted' },
      ],
    },
  };
}

function loopSpec(name: string): Record<string, unknown> {
  return {
    schemaVersion: 1,
    meta: { name },
    inputs: { type: 'object', properties: {} },
    outputs: {
      type: 'object',
      properties: {
        iterations: { type: 'array' },
        exhausted: { type: 'boolean' },
      },
      required: ['iterations'],
      additionalProperties: false,
    },
    phases: [],
    graph: {
      nodes: [
        { id: 'start', type: 'start' },
        {
          id: 'fix',
          type: 'loop',
          maxIterations: 5,
          errorMode: 'fail-fast',
          until: 'steps.work.output.done === true',
          body: {
            nodes: [
              { id: 'body-start', type: 'start' },
              {
                id: 'work',
                type: 'transform',
                code: 'const next = iteration + 1; return { count: next, done: next >= 3 };',
              },
              { id: 'body-end', type: 'end', output: { count: '{{ steps.work.output.count }}' } },
            ],
            edges: [
              { id: 'b1', from: 'body-start', fromHandle: 'out', to: 'work' },
              { id: 'b2', from: 'work', fromHandle: 'out', to: 'body-end' },
            ],
          },
        },
        { id: 'end', type: 'end', output: { iterations: '{{ steps.fix.output.iterations }}' } },
        { id: 'exhausted', type: 'end', output: { exhausted: '{{ steps.fix.output.exhausted }}' } },
      ],
      edges: [
        { id: 'e1', from: 'start', fromHandle: 'out', to: 'fix' },
        { id: 'e2', from: 'fix', fromHandle: 'done', to: 'end' },
        { id: 'e3', from: 'fix', fromHandle: 'exhausted', to: 'exhausted' },
      ],
    },
  };
}

function fanoutSpec(name: string): Record<string, unknown> {
  return {
    schemaVersion: 1,
    meta: { name },
    inputs: {
      type: 'object',
      properties: { items: { type: 'array' } },
      required: ['items'],
      additionalProperties: false,
    },
    outputs: {
      type: 'object',
      properties: {
        values: { type: 'array' },
        branch: { type: 'string' },
      },
      required: ['values', 'branch'],
      additionalProperties: false,
    },
    phases: [],
    graph: {
      nodes: [
        { id: 'start', type: 'start' },
        {
          id: 'each',
          type: 'foreach',
          items: 'inputs.items',
          maxItems: 4096,
          concurrency: 4,
          errorMode: 'fail-fast',
          streaming: false,
          body: {
            nodes: [
              { id: 'body-start', type: 'start' },
              { id: 'double', type: 'transform', code: 'return { v: item * 2 };' },
              { id: 'body-end', type: 'end' },
            ],
            edges: [
              { id: 'b1', from: 'body-start', fromHandle: 'out', to: 'double' },
              { id: 'b2', from: 'double', fromHandle: 'out', to: 'body-end' },
            ],
          },
        },
        {
          id: 'route',
          type: 'branch',
          cases: [{ id: 'all', when: 'steps.each.output.length === inputs.items.length' }],
          default: {},
        },
        {
          id: 'end',
          type: 'end',
          output: { values: '{{ steps.each.output }}', branch: 'all' },
        },
        {
          id: 'fallback',
          type: 'end',
          output: { values: '{{ steps.each.output }}', branch: 'default' },
        },
      ],
      edges: [
        { id: 'e1', from: 'start', fromHandle: 'out', to: 'each' },
        { id: 'e2', from: 'each', fromHandle: 'done', to: 'route' },
        { id: 'e3', from: 'route', fromHandle: 'case:all', to: 'end' },
        { id: 'e4', from: 'route', fromHandle: 'default', to: 'fallback' },
      ],
    },
  };
}

describe('workflow scenarios static validation', () => {
  test('loop and fanout acceptance specs validate with CORE', () => {
    const loop = validateWorkflowSpec(loopSpec('Loop until done'));
    expect(loop.issues.filter((issue) => issue.severity === 'error')).toEqual([]);
    expect(loop.valid).toBe(true);
    const fanout = validateWorkflowSpec(fanoutSpec('Fanout deterministic'));
    expect(fanout.issues.filter((issue) => issue.severity === 'error')).toEqual([]);
    expect(fanout.valid).toBe(true);
  });
});

describe('workflow scenarios HTTP acceptance', () => {
  test(
    'S2/S6: loop with transform runs until condition and returns final output',
    async () => {
      const org = await freshOrg(server, ownerAuth);
      const workflow = await createPublishedWorkflow(server, org.headers, org.orgId, {
        name: 'Loop until done',
        spec: loopSpec('Loop until done'),
      });
      const started = await jsonRequest(server, `/orgs/${org.orgId}/workflow-runs`, {
        method: 'POST',
        headers: org.headers,
        body: { workflowId: workflow.definition.id, inputs: {} },
      });
      expect(started.status).toBe(201);
      const runId = (started.body as { run: { id: string } }).run.id;
      const detail = await waitForRunStatus(server, org.headers, org.orgId, runId, ['completed'], 30_000);
      expect(detail.run.outputs).toEqual({
        iterations: [{ count: 1 }, { count: 2 }, { count: 3 }],
      });
      expect(detail.steps.some((step) => step.nodeId === 'work')).toBe(true);
    },
    40_000,
  );

  test(
    'S4/S5/S8: foreach fan-out preserves deterministic item order and branch routes on step output',
    async () => {
      const org = await freshOrg(server, ownerAuth);
      const workflow = await createPublishedWorkflow(server, org.headers, org.orgId, {
        name: 'Fanout deterministic',
        spec: fanoutSpec('Fanout deterministic'),
      });
      const items = Array.from({ length: 64 }, (_, index) => index + 1);
      const started = await jsonRequest(server, `/orgs/${org.orgId}/workflow-runs`, {
        method: 'POST',
        headers: org.headers,
        body: { workflowId: workflow.definition.id, inputs: { items }, confirm: true },
      });
      expect(started.status).toBe(201);
      const runId = (started.body as { run: { id: string } }).run.id;
      const detail = await waitForRunStatus(server, org.headers, org.orgId, runId, ['completed'], 30_000);
      expect(detail.run.outputs).toEqual({
        values: items.map((value) => ({ v: value * 2 })),
        branch: 'all',
      });
      expect(detail.steps.some((step) => step.nodeType === 'foreach' && step.status === 'ok')).toBe(
        true,
      );
    },
    40_000,
  );
  test('S1/S4/S5: agent discover -> sync foreach agent verify -> transform summary with stub model', async () => {
    const org = await freshOrg(server, ownerAuth);
    const installed = await server.installStubModelProvider({
      orgId: org.orgId,
      auth: ownerAuth,
      providerName: `scenario-stub-${crypto.randomUUID().slice(0, 6)}`,
      modelName: 'scenario-model',
      reply: { content: JSON.stringify({ id: 'any', verdict: 'pass' }) },
    });
    installed.stub.enqueueReply({
      content: JSON.stringify({
        findings: [
          { id: 'a', file: 'src/a.ts' },
          { id: 'b', file: 'src/b.ts' },
        ],
      }),
    });
    const settings = await jsonRequest(server, `/orgs/${org.orgId}/settings`, {
      method: 'PATCH',
      headers: org.headers,
      body: { defaultModelId: installed.modelId },
    });
    expect(settings.status).toBe(200);
    const modelPatch = await jsonRequest(
      server,
      `/orgs/${org.orgId}/providers/${installed.providerId}/models/${installed.modelId}`,
      { method: 'PATCH', headers: org.headers, body: { metadata: { context_length: 128000 } } },
    );
    expect(modelPatch.status).toBe(200);
    const agentResponse = await jsonRequest(server, `/orgs/${org.orgId}/agents`, {
      method: 'POST',
      headers: org.headers,
      body: { name: 'Workflow Scenario Agent' },
    });
    expect(agentResponse.status).toBe(201);
    const agentId = (agentResponse.body as { id: string }).id;

    const outcomeSchema = {
      type: 'object',
      properties: { id: { type: 'string' }, verdict: { type: 'string', enum: ['pass', 'fail'] } },
      required: ['id', 'verdict'],
      additionalProperties: false,
    };
    const spec = {
      schemaVersion: 1,
      meta: { name: 'Audit with stub agents' },
      inputs: {
        type: 'object',
        properties: { topic: { type: 'string' } },
        required: ['topic'],
        additionalProperties: false,
      },
      outputs: {
        type: 'object',
        properties: { passed: { type: 'integer' }, total: { type: 'integer' } },
        required: ['passed', 'total'],
        additionalProperties: false,
      },
      phases: [{ id: 'audit', title: 'Audit' }],
      graph: {
        nodes: [
          { id: 'start', type: 'start' },
          {
            id: 'discover',
            type: 'agent',
            phase: 'audit',
            agentId,
            prompt: 'Discover files for {{ inputs.topic }}',
            outputSchema: {
              type: 'object',
              properties: {
                findings: {
                  type: 'array',
                  items: {
                    type: 'object',
                    properties: { id: { type: 'string' }, file: { type: 'string' } },
                    required: ['id', 'file'],
                    additionalProperties: false,
                  },
                },
              },
              required: ['findings'],
              additionalProperties: false,
            },
          },
          {
            id: 'verify',
            type: 'foreach',
            items: 'steps.discover.output.findings',
            itemKey: 'item.id',
            maxItems: 64,
            concurrency: 2,
            errorMode: 'fail-fast',
            streaming: false,
            body: {
              nodes: [
                { id: 'body-start', type: 'start' },
                {
                  id: 'verify-item',
                  type: 'agent',
                  agentId,
                  prompt: 'Verify finding {{ item.id }} in {{ item.file }}',
                  outputSchema: outcomeSchema,
                },
                { id: 'body-end', type: 'end' },
              ],
              edges: [
                { id: 'b1', from: 'body-start', fromHandle: 'out', to: 'verify-item' },
                { id: 'b2', from: 'verify-item', fromHandle: 'out', to: 'body-end' },
              ],
            },
          },
          {
            id: 'summarize',
            type: 'transform',
            code: 'const results = steps.verify.output; return { passed: results.filter((entry) => entry.verdict === "pass").length, total: results.length };',
          },
          {
            id: 'end',
            type: 'end',
            output: {
              passed: '{{ steps.summarize.output.passed }}',
              total: '{{ steps.summarize.output.total }}',
            },
          },
          { id: 'empty-end', type: 'end' },
        ],
        edges: [
          { id: 'e1', from: 'start', fromHandle: 'out', to: 'discover' },
          { id: 'e2', from: 'discover', fromHandle: 'out', to: 'verify' },
          { id: 'e3', from: 'verify', fromHandle: 'done', to: 'summarize' },
          { id: 'e4', from: 'verify', fromHandle: 'empty', to: 'empty-end' },
          { id: 'e5', from: 'summarize', fromHandle: 'out', to: 'end' },
        ],
      },
    };
    const workflow = await createPublishedWorkflow(server, org.headers, org.orgId, {
      name: 'Audit with stub agents',
      spec,
    });
    const started = await jsonRequest(server, `/orgs/${org.orgId}/workflow-runs`, {
      method: 'POST',
      headers: org.headers,
      body: { workflowId: workflow.definition.id, inputs: { topic: 'src' }, confirm: true },
    });
    expect(started.status).toBe(201);
    const runId = (started.body as { run: { id: string } }).run.id;
    const detail = await waitForRunStatus(server, org.headers, org.orgId, runId, ['completed'], 40_000);
    expect(detail.run.outputs).toEqual({ passed: 2, total: 2 });
    expect(installed.stub.requests.length).toBeGreaterThanOrEqual(3);
    expect(
      installed.stub.requests.some((request) => JSON.stringify(request.body).includes('[structured-output]')),
    ).toBe(true);
    const agentSteps = detail.steps.filter((step) => step.nodeType === 'agent');
    expect(agentSteps.length).toBe(3);
    for (const step of agentSteps) {
      const attempts = step.attempts as Array<Record<string, unknown>>;
      expect(attempts[0]?.childThreadId).toBeString();
      expect(attempts[0]?.childRunId).toBeString();
    }

    // Hidden workflow threads must not appear in the public thread list or inbox.
    const listedThreads = await jsonRequest(server, `/orgs/${org.orgId}/threads`, {
      headers: org.headers,
    });
    expect(listedThreads.status).toBe(200);
    expect(
      (listedThreads.body as { items: Array<{ kind: string }> }).items.some(
        (item) => item.kind === 'workflow',
      ),
    ).toBe(false);
    const threadRepo = await server.app.container.resolve<ThreadRepositoryPort>(ThreadRepositoryPort);
    const hidden = (await threadRepo.listByOrg(org.orgId)).filter((thread) => thread.kind === 'workflow');
    expect(hidden.length).toBe(3);
  }, 45_000);

  test('S4/S5: parallel transform+script branches and foreach preserve deterministic results', async () => {
    const org = await freshOrg(server, ownerAuth);
    const workflow = await createPublishedWorkflow(server, org.headers, org.orgId, {
      name: 'Parallel script transform',
      spec: parallelAndScriptSpec('Parallel script transform'),
    });
    const started = await jsonRequest(server, `/orgs/${org.orgId}/workflow-runs`, {
      method: 'POST',
      headers: org.headers,
      body: {
        workflowId: workflow.definition.id,
        inputs: { files: Array.from({ length: 30 }, (_, index) => `file-${index}.ts`) },
        confirm: true,
      },
    });
    expect(started.status).toBe(201);
    const runId = (started.body as { run: { id: string } }).run.id;
    const detail = await waitForRunStatus(server, org.headers, org.orgId, runId, ['completed'], 30_000);
    expect(detail.run.outputs).toEqual({ tags: ['left', 'right'], scriptOk: true, total: 30 });
    expect(detail.steps.some((step) => step.nodeType === 'script' && step.status === 'ok')).toBe(true);
  }, 35_000);

  test('S2/S6: loop exhausted branch reports iterations and exhausted flag', async () => {
    const org = await freshOrg(server, ownerAuth);
    const workflow = await createPublishedWorkflow(server, org.headers, org.orgId, {
      name: 'Loop exhausted',
      spec: loopExhaustedSpec('Loop exhausted'),
    });
    const started = await jsonRequest(server, `/orgs/${org.orgId}/workflow-runs`, {
      method: 'POST',
      headers: org.headers,
      body: { workflowId: workflow.definition.id, inputs: {} },
    });
    expect(started.status).toBe(201);
    const runId = (started.body as { run: { id: string } }).run.id;
    const detail = await waitForRunStatus(server, org.headers, org.orgId, runId, ['completed'], 30_000);
    expect(detail.run.outputs).toEqual({
      rounds: [{ iteration: 1 }, { iteration: 2 }],
      exhausted: true,
    });
  }, 35_000);

  test('S3: worktree-per-item validates and fails with typed workspace_unavailable when no git source exists', async () => {
    const org = await freshOrg(server, ownerAuth);
    const spec = fanoutSpec('Worktree structural');
    const each = (spec.graph as { nodes: Array<Record<string, unknown>> }).nodes.find(
      (node) => node.id === 'each',
    ) as Record<string, unknown>;
    each.workspace = { kind: 'worktree-per-item' };
    each.worktreePolicy = 'cleanup-on-success';
    each.items = 'inputs.items';
    // Remove inputs requirement mismatch by using an input schema with items.
    const created = await createWorkflow(server, org.headers, org.orgId, {
      name: 'Worktree structural',
      spec,
    });
    expect(created.definition.id).toBeDefined();
    const draft = (created.definition as { draft?: { capabilities?: { usesWorktrees?: boolean } } }).draft;
    expect(draft?.capabilities?.usesWorktrees).toBe(true);
    const published = await jsonRequest(
      server,
      `/orgs/${org.orgId}/workflows/${created.definition.id}/publish`,
      { method: 'POST', headers: org.headers, body: {} },
    );
    expect(published.status).toBe(200);
    const started = await jsonRequest(server, `/orgs/${org.orgId}/workflow-runs`, {
      method: 'POST',
      headers: org.headers,
      body: { workflowId: created.definition.id, inputs: { items: [1, 2] } },
    });
    expect(started.status).toBe(201);
    const runId = (started.body as { run: { id: string } }).run.id;
    const detail = await waitForRunStatus(server, org.headers, org.orgId, runId, ['failed'], 30_000);
    expect(detail.run.errorCode).toBe('workspace_unavailable');
    expect(detail.steps.some((step) => step.nodeType === 'foreach' && step.status === 'failed')).toBe(true);
  }, 35_000);

  test('S9: trigger fire starts workflow with typed args, origin and idempotent runKey dedupe', async () => {
    const org = await freshOrg(server, ownerAuth);
    const workflow = await createPublishedWorkflow(server, org.headers, org.orgId, {
      name: 'Triggered echo',
      spec: inputSpec('Triggered echo'),
    });
    const triggers = await server.app.container.resolve<TriggerInstanceRepositoryPort>(
      TriggerInstanceRepositoryPort,
    );
    const fireTrigger = await server.app.container.resolve<FireTriggerUseCase>(FireTriggerUseCase);
    const now = new Date().toISOString();
    const instanceId = crypto.randomUUID();
    const createdInstance = await triggers.create({
      id: instanceId,
      orgId: org.orgId,
      addonId: 'harnesys.scheduler',
      triggerId: 'scheduler.cron',
      label: 'QA scheduled workflow',
      configJson: JSON.stringify({ cron: '0 9 * * *' }),
      instructions: '',
      targetJson: JSON.stringify({
        kind: 'workflow',
        workflowId: workflow.definition.id,
        args: { name: '{{payload.name}}' },
      }),
      enabled: true,
      once: false,
      archivedAt: null,
      archivedFromEnabled: true,
      createdByUserId: null,
      createdAt: now,
      updatedAt: now,
    });

    const fired = await fireTrigger.execute({
      orgId: org.orgId,
      addonId: 'harnesys.scheduler',
      instanceId: createdInstance.id,
      runKey: 'qa-s9-run-1',
      payload: { name: 'nightly-audit' },
    });
    expect(fired.outcome).toBe('fired');
    expect(fired.runId).toBeString();
    const runId = fired.runId as string;
    const completed = await waitForRunStatus(server, org.headers, org.orgId, runId, ['completed'], 30_000);
    expect(completed.run.outputs).toEqual({ echo: 'nightly-audit' });
    expect(completed.run.origin).toBe('schedule');
    expect(completed.run.originRef).toMatchObject({
      triggerKind: 'harnesys.scheduler.scheduler.cron',
      scheduleId: createdInstance.id,
      fireId: `${createdInstance.id}:qa-s9-run-1`,
    });

    const duplicate = await fireTrigger.execute({
      orgId: org.orgId,
      addonId: 'harnesys.scheduler',
      instanceId: createdInstance.id,
      runKey: 'qa-s9-run-1',
      payload: { name: 'duplicate' },
    });
    expect(duplicate.outcome).toBe('suppressed');
    const runs = await jsonRequest(server, `/orgs/${org.orgId}/workflow-runs`, {
      headers: org.headers,
    });
    expect((runs.body as { items: Array<{ id: string }> }).items.filter((item) => item.id === runId)).toHaveLength(1);

    // A workflow target pointing at a draft-only definition fails with an actionable error.
    const draft = await createWorkflow(server, org.headers, org.orgId, {
      name: 'Draft trigger target',
      spec: inputSpec('Draft trigger target'),
    });
    const draftInstanceId = crypto.randomUUID();
    const createdDraftInstance = await triggers.create({
      id: draftInstanceId,
      orgId: org.orgId,
      addonId: 'harnesys.webhook',
      triggerId: 'webhook.http',
      label: 'QA webhook draft',
      configJson: '{}',
      instructions: '',
      targetJson: JSON.stringify({ kind: 'workflow', workflowId: draft.definition.id }),
      enabled: true,
      once: false,
      archivedAt: null,
      archivedFromEnabled: true,
      createdByUserId: null,
      createdAt: now,
      updatedAt: now,
    });
    await expect(
      fireTrigger.execute({
        orgId: org.orgId,
        addonId: 'harnesys.webhook',
        instanceId: createdDraftInstance.id,
        runKey: 'qa-s9-draft',
        payload: {},
      }),
    ).rejects.toThrow(/no published version|no active published version/i);
  }, 35_000);

});
