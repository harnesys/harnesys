import { describe, expect, test } from 'bun:test';
import { createRuntimeHarness } from './workflow-runtime.fixture.ts';
import { edge, endNode, makeSpec, startNode, WORKFLOW_ID } from './workflow-spec.fixtures.ts';

describe('workflow containers', () => {
  test('parallel collect-null preserves declaration order and reports null for failed branch', async () => {
    const h = createRuntimeHarness();
    const branch = (ok: boolean) =>
      makeSpec({
        nodes: [
          startNode(),
          ok
            ? { id: 'ok', type: 'transform', code: 'return { ok: true };' }
            : { id: 'bad', type: 'transform', code: 'throw new Error("branch failed");' },
          endNode(),
        ],
        edges: [edge('start', ok ? 'ok' : 'bad'), edge(ok ? 'ok' : 'bad', 'end')],
      });
    const spec = makeSpec({
      inputs: { type: 'object' },
      nodes: [
        startNode(),
        {
          id: 'par',
          type: 'parallel',
          branches: [
            { id: 'good', graph: branch(true).graph },
            { id: 'bad', graph: branch(false).graph },
          ],
          errorMode: 'collect-null',
        },
        endNode(),
      ],
      edges: [
        edge('start', 'par'),
        edge('par', 'end', 'done', 'done'),
        edge('par', 'end', 'error', 'error-edge'),
      ],
    });
    h.registerWorkflow(WORKFLOW_ID, spec);
    const run = await h.start(WORKFLOW_ID, {});
    await h.driveUntil(async () => (await h.run(run.id)).status === 'completed');
    const settled = await h.run(run.id);
    expect(settled.status).toBe('completed');
    expect(settled.outputs).toEqual({ good: { ok: true }, bad: null });
  });

  test('parallel fail-fast fails the run with branch error', async () => {
    const h = createRuntimeHarness();
    const branch = (ok: boolean) =>
      makeSpec({
        nodes: [
          startNode(),
          ok
            ? { id: 'ok', type: 'transform', code: 'return 1;' }
            : { id: 'bad', type: 'transform', code: 'throw new Error("nope");' },
          endNode(),
        ],
        edges: [edge('start', ok ? 'ok' : 'bad'), edge(ok ? 'ok' : 'bad', 'end')],
      });
    const spec = makeSpec({
      inputs: { type: 'object' },
      nodes: [
        startNode(),
        {
          id: 'par',
          type: 'parallel',
          branches: [
            { id: 'first', graph: branch(true).graph },
            { id: 'second', graph: branch(false).graph },
          ],
          errorMode: 'fail-fast',
        },
        endNode(),
      ],
      edges: [edge('start', 'par'), edge('par', 'end', 'done')],
    });
    h.registerWorkflow(WORKFLOW_ID, spec);
    const run = await h.start(WORKFLOW_ID, {});
    await h.driveUntil(async () => (await h.run(run.id)).status === 'failed');
    expect((await h.run(run.id)).error?.code).toBe('transform_failed');
  });

  test('loop runs body until condition and returns iterations', async () => {
    const h = createRuntimeHarness();
    const body = makeSpec({
      nodes: [
        startNode(),
        { id: 'inc', type: 'transform', code: 'return { iteration: iteration + 1 };' },
        endNode('end', { iteration: '{{ steps.inc.output.iteration }}' }),
      ],
      edges: [edge('start', 'inc'), edge('inc', 'end')],
    });
    const spec = makeSpec({
      inputs: { type: 'object' },
      nodes: [
        startNode(),
        {
          id: 'retry',
          type: 'loop',
          body: body.graph,
          until: 'steps.inc.output.iteration >= 2',
          maxIterations: 5,
          errorMode: 'fail-fast',
        },
        endNode('done', { iterations: '{{ steps.retry.output.iterations }}' }),
        endNode('exhausted', { exhausted: '{{ steps.retry.output.exhausted }}' }),
      ],
      edges: [
        edge('start', 'retry'),
        edge('retry', 'done', 'done'),
        edge('retry', 'exhausted', 'exhausted'),
      ],
    });
    h.registerWorkflow(WORKFLOW_ID, spec);
    const run = await h.start(WORKFLOW_ID, {});
    await h.driveUntil(async () => (await h.run(run.id)).status === 'completed');
    expect((await h.run(run.id)).outputs).toEqual({
      iterations: [{ iteration: 1 }, { iteration: 2 }],
    });
  });

  test('loop exhausts maxIterations and routes exhausted handle', async () => {
    const h = createRuntimeHarness();
    const body = makeSpec({
      nodes: [
        startNode(),
        { id: 'inc', type: 'transform', code: 'return { iteration: iteration + 1 };' },
        endNode('end', { iteration: '{{ steps.inc.output.iteration }}' }),
      ],
      edges: [edge('start', 'inc'), edge('inc', 'end')],
    });
    const spec = makeSpec({
      inputs: { type: 'object' },
      nodes: [
        startNode(),
        {
          id: 'retry',
          type: 'loop',
          body: body.graph,
          until: 'iteration > 99',
          maxIterations: 3,
          errorMode: 'fail-fast',
        },
        endNode('done', { iterations: '{{ steps.retry.output.iterations }}' }),
        endNode('exhausted', { exhausted: '{{ steps.retry.output.exhausted }}' }),
      ],
      edges: [
        edge('start', 'retry'),
        edge('retry', 'done', 'done'),
        edge('retry', 'exhausted', 'exhausted'),
      ],
    });
    h.registerWorkflow(WORKFLOW_ID, spec);
    const run = await h.start(WORKFLOW_ID, {});
    await h.driveUntil(async () => (await h.run(run.id)).status === 'completed');
    expect((await h.run(run.id)).outputs).toEqual({ exhausted: true });
    const loopStep = await h.step(run.id, 'root/loop:retry');
    expect(loopStep.output).toEqual({
      iterations: [{ iteration: 1 }, { iteration: 2 }, { iteration: 3 }],
      exhausted: true,
    });
  });
});
