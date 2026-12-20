import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import {
  WORKFLOW_FANOUT_MAX_ITEMS,
  WORKFLOW_MAX_AGENT_CALLS,
  WorkflowSpecSchema,
} from '@harnesys/contracts';
import {
  evaluateTransform,
  parseWorkflowSpec,
  preflightWorkflow,
  validateWorkflowSpec,
} from 'harnesys';
import type { AuthSession, TestServer } from '../../harness/index.ts';
import {
  AGENT_ID,
  createPublishedWorkflow,
  createWorkflow,
  expectError,
  foreachSpec,
  freshOrg,
  jsonRequest,
  startQaServer,
} from '../helpers.ts';

describe('workflow scale limits (pure CORE/SB)', () => {
  test('4096-element foreach validates, compiles and preflights without errors', () => {
    const spec = parseWorkflowSpec(foreachSpec('S8 foreach', { maxItems: 4096 }));
    const validation = validateWorkflowSpec(spec);
    expect(validation.valid).toBe(true);

    const items = Array.from({ length: WORKFLOW_FANOUT_MAX_ITEMS }, (_, index) => index);
    const started = performance.now();
    const preflight = preflightWorkflow(spec, { items });
    const elapsed = performance.now() - started;
    expect(preflight.agentCalls).toEqual({ kind: 'exact', value: 0 });
    expect(preflight.warnings.some((warning) => warning.code === 'large_fanout')).toBe(true);
    expect(preflight.limits.fanoutMaxItems).toBe(WORKFLOW_FANOUT_MAX_ITEMS);
    expect(elapsed).toBeLessThan(3000);
  });

  test('1000 agent calls are allowed, 1001 exceed the named limit in preflight', () => {
    const agentBody = {
      id: 'work',
      type: 'agent',
      agentId: AGENT_ID,
      prompt: 'Process {{ item }}',
      outputSchema: {
        type: 'object',
        properties: { ok: { type: 'boolean' } },
        required: ['ok'],
        additionalProperties: false,
      },
    };
    const spec = parseWorkflowSpec(
      foreachSpec('S8 agents', { bodyNode: agentBody, maxItems: 4096 }),
    );
    const allowed = preflightWorkflow(spec, {
      items: Array.from({ length: WORKFLOW_MAX_AGENT_CALLS }, (_, index) => index),
    });
    expect(allowed.agentCalls).toEqual({
      kind: 'exact',
      value: WORKFLOW_MAX_AGENT_CALLS,
    });
    expect(
      allowed.warnings.some((warning) => warning.severity === 'error'),
    ).toBe(false);

    const exceeded = preflightWorkflow(spec, {
      items: Array.from({ length: WORKFLOW_MAX_AGENT_CALLS + 1 }, (_, index) => index),
    });
    expect(
      exceeded.warnings.some(
        (warning) => warning.code === 'agent_calls_exceed_limit' && warning.severity === 'error',
      ),
    ).toBe(true);
    expect(exceeded.limits.maxAgentCalls).toBe(WORKFLOW_MAX_AGENT_CALLS);
  });

  test('over-limit fan-out and concurrency are rejected by schemas and validation', () => {
    const overMaxItems = foreachSpec('Over max items', { maxItems: 4097 });
    expect(WorkflowSpecSchema.safeParse(overMaxItems).success).toBe(false);
    const coreValidation = validateWorkflowSpec(overMaxItems);
    expect(coreValidation.valid).toBe(false);
    expect(coreValidation.issues.some((issue) => issue.code === 'schema_invalid')).toBe(true);

    const overConcurrency = foreachSpec('Over concurrency');
    const each = (overConcurrency.graph as { nodes: Array<Record<string, unknown>> }).nodes.find(
      (node) => node.type === 'foreach',
    );
    if (each !== undefined) {
      each.concurrency = 257;
    }
    expect(WorkflowSpecSchema.safeParse(overConcurrency).success).toBe(false);

    const tooManyNodes = {
      schemaVersion: 1,
      meta: { name: 'Too many nodes' },
      inputs: { type: 'object' },
      outputs: {},
      phases: [],
      graph: {
        nodes: Array.from({ length: 1001 }, (_, index) => ({
          id: `n${index}`,
          type: 'note',
          text: 'x',
        })),
        edges: [],
      },
    };
    expect(WorkflowSpecSchema.safeParse(tooManyNodes).success).toBe(false);
  });

  test('sandbox handles a 4096-item transform deterministically within limits', async () => {
    const items = Array.from({ length: 4096 }, (_, index) => ({ index, score: index % 17 }));
    const source = `const values = input.items.map((entry) => entry.score).filter((n) => n > 2);
      return { count: input.items.length, sum: values.reduce((a, b) => a + b, 0), last: input.items[input.items.length - 1].index };`;
    const started = performance.now();
    const first = await evaluateTransform(source, { input: { items } }, { timeoutMs: 5000 });
    const second = await evaluateTransform(source, { input: { items } }, { timeoutMs: 5000 });
    expect(first).toEqual(second);
    expect((first as { count: number }).count).toBe(4096);
    expect((first as { last: number }).last).toBe(4095);
    expect(performance.now() - started).toBeLessThan(5000);
  });
});

describe('workflow scale limits over HTTP', () => {
  let server: TestServer;
  let ownerAuth: AuthSession;

  beforeAll(async () => {
    server = await startQaServer();
    ownerAuth = await server.login();
  });

  afterAll(async () => {
    await server.close();
  });

  test('preflight API handles 4096 items and surfaces agent call limit errors', async () => {
    const org = await freshOrg(server, ownerAuth);
    const agentBody = {
      id: 'work',
      type: 'agent',
      agentId: AGENT_ID,
      prompt: 'Process {{ item }}',
    };
    const agentSpec = foreachSpec('HTTP fanout agents', {
      bodyNode: agentBody,
      maxItems: 4096,
    });
    const allowed = await jsonRequest(server, `/orgs/${org.orgId}/workflows/preflight`, {
      method: 'POST',
      headers: org.headers,
      body: {
        spec: agentSpec,
        inputs: { items: Array.from({ length: 1000 }, (_, index) => index) },
      },
    });
    expect(allowed.status).toBe(200);
    const allowedBody = allowed.body as {
      agentCalls: { kind: string; value?: number };
      warnings: Array<{ code: string; severity: string }>;
    };
    expect(allowedBody.agentCalls).toEqual({ kind: 'exact', value: 1000 });
    expect(
      allowedBody.warnings.some(
        (warning) => warning.code === 'agent_calls_exceed_limit' && warning.severity === 'error',
      ),
    ).toBe(false);

    const exceeded = await jsonRequest(server, `/orgs/${org.orgId}/workflows/preflight`, {
      method: 'POST',
      headers: org.headers,
      body: {
        spec: agentSpec,
        inputs: { items: Array.from({ length: 1001 }, (_, index) => index) },
      },
    });
    expect(exceeded.status).toBe(200);
    expect(
      (exceeded.body as { warnings: Array<{ code: string; severity: string }> }).warnings.some(
        (warning) => warning.code === 'agent_calls_exceed_limit' && warning.severity === 'error',
      ),
    ).toBe(true);

    const largeTransformSpec = foreachSpec('HTTP fanout transform', { maxItems: 4096 });
    const large = await jsonRequest(server, `/orgs/${org.orgId}/workflows/preflight`, {
      method: 'POST',
      headers: org.headers,
      body: {
        spec: largeTransformSpec,
        inputs: { items: Array.from({ length: 4096 }, (_, index) => index) },
      },
    });
    expect(large.status).toBe(200);
    const largeBody = large.body as {
      steps: { kind: string; value?: number };
      warnings: Array<{ code: string }>;
    };
    expect(largeBody.steps.kind).toBe('exact');
    expect(largeBody.warnings.some((warning) => warning.code === 'large_fanout')).toBe(true);

    // Over-limit definitions are rejected before persistence.
    const rejected = await jsonRequest(server, `/orgs/${org.orgId}/workflows`, {
      method: 'POST',
      headers: org.headers,
      body: { name: 'Over limit', spec: foreachSpec('Over limit', { maxItems: 5000 }) },
    });
    expectError(rejected, 400, 'VALIDATION_ERROR');

    // A valid 4096-item workflow persists and publishes.
    const created = await createWorkflow(server, org.headers, org.orgId, {
      name: 'Max fanout',
      spec: largeTransformSpec,
    });
    expect(created.definition.id).toBeDefined();

    // Starting a run whose inputs push agent calls beyond the 1000 limit fails preflight.
    const overAgents = await createPublishedWorkflow(server, org.headers, org.orgId, {
      name: 'Run over agent limit',
      spec: agentSpec,
    });
    const rejectedRun = await jsonRequest(server, `/orgs/${org.orgId}/workflow-runs`, {
      method: 'POST',
      headers: org.headers,
      body: {
        workflowId: overAgents.definition.id,
        inputs: { items: Array.from({ length: 1001 }, (_, index) => index) },
      },
    });
    const rejectedError = expectError(rejectedRun, 400, 'VALIDATION_ERROR');
    expect(JSON.stringify(rejectedError.details)).toContain('agent_calls_exceed_limit');
  });
});
