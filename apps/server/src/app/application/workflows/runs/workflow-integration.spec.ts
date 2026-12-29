import { describe, expect, test } from 'bun:test';
import { createRuntimeHarness } from './workflow-runtime.fixture.ts';
import { edge, endNode, makeSpec, startNode, WORKFLOW_ID } from './workflow-spec.fixtures.ts';

const SECRET = 'integration-secret-42';
const SECRET_KEY = 'secret:API_TOKEN';

function seedSecret(h: ReturnType<typeof createRuntimeHarness>): void {
  h.secrets.set(h.orgId, SECRET_KEY, SECRET);
}

describe('workflow integration nodes', () => {
  test('http step resolves Vault auth, renders templates, redacts output and audits', async () => {
    const h = createRuntimeHarness();
    seedSecret(h);
    h.http.onExecute = (request) => ({
      status: 'ok',
      statusCode: 200,
      ok: true,
      headers: { 'content-type': 'application/json', 'x-echo': SECRET },
      body: { id: 'item-1', token: SECRET, label: request.url },
      durationMs: 3,
    });
    h.registerWorkflow(
      WORKFLOW_ID,
      makeSpec({
        inputs: {
          type: 'object',
          properties: { id: { type: 'string' } },
          required: ['id'],
        },
        nodes: [
          startNode(),
          {
            id: 'fetch',
            type: 'http',
            method: 'POST',
            url: 'https://api.example.test/items/{{ inputs.id }}',
            headers: { 'X-Trace': '{{ inputs.id }}' },
            query: { region: 'eu' },
            body: { id: '{{ inputs.id }}', token: `\${secret:API_TOKEN}` },
            auth: 'secret:API_TOKEN',
            outputSchema: {
              type: 'object',
              properties: {
                status: { type: 'number' },
                body: {
                  type: 'object',
                  properties: { id: { type: 'string' }, token: { type: 'string' } },
                  required: ['id'],
                },
              },
              required: ['status', 'body'],
            },
          },
          endNode('end', { id: '{{ steps.fetch.output.body.id }}' }),
        ],
        edges: [edge('start', 'fetch'), edge('fetch', 'end')],
      }),
    );
    const run = await h.start(WORKFLOW_ID, { id: 'abc' });
    await h.driveUntil(async () => (await h.run(run.id)).status === 'completed');
    const settled = await h.run(run.id);
    expect(settled.status).toBe('completed');
    expect(settled.outputs).toEqual({ id: 'item-1' });
    const request = h.http.requests[0];
    expect(request).toMatchObject({
      method: 'POST',
      url: 'https://api.example.test/items/abc',
      query: { region: 'eu' },
      headers: {
        'X-Trace': 'abc',
        Authorization: `Bearer ${SECRET}`,
        'content-type': 'application/json',
      },
    });
    expect(JSON.parse(request?.body ?? '{}')).toEqual({ id: 'abc', token: SECRET });
    const step = await h.step(run.id, 'root/http:fetch');
    expect(step.output).toEqual({
      status: 200,
      ok: true,
      headers: { 'content-type': 'application/json', 'x-echo': '[redacted:API_TOKEN]' },
      body: { id: 'item-1', token: '[redacted:API_TOKEN]', label: request?.url },
    });
    expect(JSON.stringify({ settled, step })).not.toContain(SECRET);
    expect(h.audit.rows.some((row) => row.action === 'workflow.step.http')).toBe(true);
  });

  test('http non-2xx fails with http_failed and routes to the error edge', async () => {
    const h = createRuntimeHarness();
    seedSecret(h);
    h.http.onExecute = () => ({
      status: 'ok',
      statusCode: 503,
      ok: false,
      headers: {
        'content-type': 'application/json',
        'set-cookie': `session=${SECRET}`,
        authorization: `Bearer ${SECRET}`,
        'x-request-id': 'req-1',
      },
      body: {
        error: 'unavailable',
        detail: SECRET,
        filler: 'x'.repeat(5000),
      },
      durationMs: 2,
    });
    h.registerWorkflow(
      WORKFLOW_ID,
      makeSpec({
        inputs: { type: 'object' },
        nodes: [
          startNode(),
          {
            id: 'call',
            type: 'http',
            method: 'GET',
            url: 'https://api.example.test',
            auth: 'secret:API_TOKEN',
            onError: 'error-edge',
          },
          endNode('ok'),
          endNode('failed', { route: 'failed' }),
        ],
        edges: [
          edge('start', 'call'),
          { id: 'e-ok', from: 'call', fromHandle: 'out', to: 'ok' },
          { id: 'e-err', from: 'call', fromHandle: 'error', to: 'failed' },
        ],
      }),
    );
    const run = await h.start(WORKFLOW_ID, {});
    await h.driveUntil(async () => (await h.run(run.id)).status === 'completed');
    expect((await h.run(run.id)).outputs).toEqual({ route: 'failed' });
    const step = await h.step(run.id, 'root/http:call');
    expect(step.status).toBe('failed');
    expect(step.error).toMatchObject({
      code: 'http_failed',
      details: {
        status: 503,
        bodyTruncated: true,
      },
    });
    const details = step.error?.details as {
      bodyPreview?: string;
      headers?: unknown;
      body?: unknown;
    };
    expect(details.headers).toBeUndefined();
    expect(details.body).toBeUndefined();
    expect(details.bodyPreview?.length).toBeLessThan(3000);
    expect(details.bodyPreview).toContain('[redacted:API_TOKEN]');
    expect(JSON.stringify(step)).not.toContain(SECRET);
    expect(JSON.stringify(step)).not.toContain('set-cookie');
    expect(JSON.stringify(step)).not.toContain('x-request-id');
  });

  test('http timeout fails with http_timeout', async () => {
    const h = createRuntimeHarness();
    h.http.onExecute = () => ({ status: 'timeout', durationMs: 10 });
    h.registerWorkflow(
      WORKFLOW_ID,
      makeSpec({
        inputs: { type: 'object' },
        nodes: [
          startNode(),
          {
            id: 'slow',
            type: 'http',
            method: 'GET',
            url: 'https://api.example.test',
            timeoutMs: 10,
          },
          endNode(),
        ],
        edges: [edge('start', 'slow'), edge('slow', 'end')],
      }),
    );
    const run = await h.start(WORKFLOW_ID, {});
    await h.driveUntil(async () => (await h.run(run.id)).status === 'failed');
    expect((await h.run(run.id)).error?.code).toBe('http_timeout');
  });

  test('tool step calls the direct executor with Vault-resolved input and audits', async () => {
    const h = createRuntimeHarness();
    seedSecret(h);
    h.tools.onExecute = (request) => ({
      status: 'ok',
      output: { echo: (request.input as { query?: string }).query, token: SECRET },
    });
    h.registerWorkflow(
      WORKFLOW_ID,
      makeSpec({
        inputs: {
          type: 'object',
          properties: { query: { type: 'string' } },
          required: ['query'],
        },
        nodes: [
          startNode(),
          {
            id: 'lookup',
            type: 'tool',
            name: 'github__search_issues',
            input: { query: '{{ inputs.query }}', token: `\${secret:API_TOKEN}` },
            outputSchema: {
              type: 'object',
              properties: { echo: { type: 'string' }, token: { type: 'string' } },
              required: ['echo'],
            },
          },
          endNode('end', { echo: '{{ steps.lookup.output.echo }}' }),
        ],
        edges: [edge('start', 'lookup'), edge('lookup', 'end')],
      }),
    );
    const run = await h.start(WORKFLOW_ID, { query: 'bug' });
    await h.driveUntil(async () => (await h.run(run.id)).status === 'completed');
    expect((await h.run(run.id)).outputs).toEqual({ echo: 'bug' });
    expect(h.tools.requests[0]).toMatchObject({
      name: 'github__search_issues',
      input: { query: 'bug', token: SECRET },
      actor: { kind: 'user' },
    });
    const step = await h.step(run.id, 'root/tool:lookup');
    expect(step.output).toEqual({ echo: 'bug', token: '[redacted:API_TOKEN]' });
    expect(h.audit.rows.some((row) => row.action === 'workflow.step.tool')).toBe(true);
  });

  test('tool outputSchema mismatch fails the step', async () => {
    const h = createRuntimeHarness();
    h.tools.onExecute = () => ({ status: 'ok', output: { wrong: true } });
    h.registerWorkflow(
      WORKFLOW_ID,
      makeSpec({
        inputs: { type: 'object' },
        nodes: [
          startNode(),
          {
            id: 'lookup',
            type: 'tool',
            name: 'github__search_issues',
            input: {},
            outputSchema: {
              type: 'object',
              properties: { echo: { type: 'string' } },
              required: ['echo'],
            },
          },
          endNode(),
        ],
        edges: [edge('start', 'lookup'), edge('lookup', 'end')],
      }),
    );
    const run = await h.start(WORKFLOW_ID, {});
    await h.driveUntil(async () => (await h.run(run.id)).status === 'failed');
    const failed = await h.run(run.id);
    expect(failed.error?.code).toBe('tool_invalid_output');
    expect(failed.error?.message).toContain('outputSchema');
  });

  test('launcher rejects missing Vault refs in http and tool nodes', async () => {
    const h = createRuntimeHarness();
    h.registerWorkflow(
      WORKFLOW_ID,
      makeSpec({
        inputs: { type: 'object' },
        nodes: [
          startNode(),
          {
            id: 'call',
            type: 'http',
            method: 'GET',
            url: 'https://api.example.test',
            auth: 'secret:MISSING',
          },
          {
            id: 'lookup',
            type: 'tool',
            name: 'github__search_issues',
            input: { token: `\${secret:TOOL_TOKEN}` },
          },
          endNode(),
        ],
        edges: [edge('start', 'call'), edge('call', 'lookup'), edge('lookup', 'end')],
      }),
    );
    let error: unknown;
    try {
      await h.start(WORKFLOW_ID, {});
    } catch (caught) {
      error = caught;
    }
    const details = (
      error as {
        details?: {
          code?: string;
          warnings?: Array<{ code: string; message: string; nodeId?: string }>;
        };
      }
    )?.details;
    expect(details?.code).toBe('validation_error');
    const vaultWarnings = (details?.warnings ?? []).filter(
      (warning) => warning.code === 'vault_secret_missing',
    );
    expect(vaultWarnings.map((warning) => warning.nodeId).sort()).toEqual(['call', 'lookup']);
    expect(
      vaultWarnings.some((warning) => warning.message.includes('http "call" field "auth"')),
    ).toBe(true);
    expect(
      vaultWarnings.some((warning) => warning.message.includes('tool "lookup" field "input"')),
    ).toBe(true);
  });
});
