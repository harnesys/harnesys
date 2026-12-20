import { afterAll, describe, expect, test } from 'bun:test';
import { validateWorkflowSpec } from 'harnesys';
import type { AuthSession, TestServer } from '../../harness/index.ts';
import {
  createPublishedWorkflow,
  freshOrg,
  jsonRequest,
  probeRuntime,
  waitForRunStatus,
  startQaServer,
} from '../helpers.ts';

const server: TestServer = await startQaServer();
const ownerAuth: AuthSession = await server.login();
const runtime = await probeRuntime(server, ownerAuth);
if (runtime.pending) {
  console.warn(
    `[workflows/qa] scenario runtime API pending wiring (definition reader placeholder): ${runtime.message}`,
  );
}
afterAll(async () => {
  await server.close();
});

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

describe('workflow scenarios HTTP acceptance (pending final SR-DEF/SR-RUN wiring)', () => {
  test.skipIf(runtime.pending)(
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

  test.skipIf(runtime.pending)(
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
        body: { workflowId: workflow.definition.id, inputs: { items } },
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
});
