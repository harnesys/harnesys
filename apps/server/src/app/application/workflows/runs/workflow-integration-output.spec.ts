import { describe, expect, test } from 'bun:test';
import { createRuntimeHarness } from './workflow-runtime.fixture.ts';
import { edge, endNode, makeSpec, startNode, WORKFLOW_ID } from './workflow-spec.fixtures.ts';

describe('workflow integration node output schemas', () => {
  test('http outputSchema mismatch is retryable via invalid-output', async () => {
    const h = createRuntimeHarness();
    let calls = 0;
    h.http.onExecute = () => {
      calls += 1;
      return {
        status: 'ok',
        statusCode: 200,
        ok: true,
        headers: {},
        body: calls === 1 ? { wrong: true } : { id: 'ok-2' },
        durationMs: 1,
      };
    };
    h.registerWorkflow(
      WORKFLOW_ID,
      makeSpec({
        inputs: { type: 'object' },
        nodes: [
          startNode(),
          {
            id: 'fetch',
            type: 'http',
            method: 'GET',
            url: 'https://api.example.test/items',
            outputSchema: {
              type: 'object',
              properties: {
                status: { type: 'number' },
                ok: { type: 'boolean' },
                body: {
                  type: 'object',
                  properties: { id: { type: 'string' } },
                  required: ['id'],
                },
              },
              required: ['status', 'ok', 'body'],
            },
            retry: {
              maxAttempts: 2,
              backoffMs: 0,
              backoffMultiplier: 1,
              retryOn: ['invalid-output'],
            },
          },
          endNode('end', { id: '{{ steps.fetch.output.body.id }}' }),
        ],
        edges: [edge('start', 'fetch'), edge('fetch', 'end')],
      }),
    );
    const run = await h.start(WORKFLOW_ID, {});
    await h.driveUntil(async () => (await h.run(run.id)).status === 'completed');
    expect((await h.run(run.id)).outputs).toEqual({ id: 'ok-2' });
    expect(calls).toBe(2);
    const step = await h.step(run.id, 'root/http:fetch');
    const attempts = await h.steps.listAttempts(step.id);
    expect(attempts.map((attempt) => attempt.error?.code ?? null)).toEqual([
      'http_invalid_output',
      null,
    ]);
  });
});
