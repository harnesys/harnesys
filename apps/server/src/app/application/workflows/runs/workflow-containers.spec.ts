import { describe, expect, test } from 'bun:test';
import { createRuntimeHarness } from './workflow-runtime.fixture.ts';
import { agentState } from './workflow-runtime.step-fakes.ts';
import {
  AGENT_ID,
  edge,
  endNode,
  makeSpec,
  startNode,
  WORKFLOW_ID,
} from './workflow-spec.fixtures.ts';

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

  test('foreach error edge does not hide a failed item in fail-fast mode', async () => {
    const h = createRuntimeHarness();
    const body = makeSpec({
      nodes: [
        startNode(),
        {
          id: 'mk',
          type: 'transform',
          code: 'if (item === "bad") { throw new Error("boom"); } return { v: item, i: index };',
          onError: 'error-edge',
        },
        endNode('end', { v: '{{ steps.mk.output.v }}', i: '{{ steps.mk.output.i }}' }),
      ],
      edges: [edge('start', 'mk'), edge('mk', 'end', 'out'), edge('mk', 'end', 'error')],
    });
    const spec = makeSpec({
      inputs: { type: 'object' },
      nodes: [
        startNode(),
        {
          id: 'fan',
          type: 'foreach',
          items: '["ok","bad","ok2"]',
          body: body.graph,
          maxItems: 10,
          concurrency: 1,
          errorMode: 'fail-fast',
          streaming: false,
        },
        endNode('end'),
      ],
      edges: [edge('start', 'fan'), edge('fan', 'end', 'done')],
    });
    h.registerWorkflow(WORKFLOW_ID, spec);
    const run = await h.start(WORKFLOW_ID, {});
    await h.driveUntil(async () => (await h.run(run.id)).status === 'failed');
    const settled = await h.run(run.id);
    expect(settled.status).toBe('failed');
    expect(settled.error).toMatchObject({
      code: 'transform_failed',
      pathKey: 'root/foreach:fan[1]/transform:mk',
    });
  });

  test('foreach collect-errors records items failed through an error edge', async () => {
    const h = createRuntimeHarness();
    const body = makeSpec({
      nodes: [
        startNode(),
        {
          id: 'mk',
          type: 'transform',
          code: 'if (item === "bad") { throw new Error("boom"); } return { v: item, i: index };',
          onError: 'error-edge',
        },
        endNode('end', { v: '{{ steps.mk.output.v }}', i: '{{ steps.mk.output.i }}' }),
      ],
      edges: [edge('start', 'mk'), edge('mk', 'end', 'out'), edge('mk', 'end', 'error')],
    });
    const spec = makeSpec({
      inputs: { type: 'object' },
      nodes: [
        startNode(),
        {
          id: 'fan',
          type: 'foreach',
          items: '["ok","bad","ok2"]',
          body: body.graph,
          maxItems: 10,
          concurrency: 1,
          errorMode: 'collect-errors',
          streaming: false,
        },
        endNode('end', { out: '{{ steps.fan.output }}' }),
      ],
      edges: [edge('start', 'fan'), edge('fan', 'end', 'done')],
    });
    h.registerWorkflow(WORKFLOW_ID, spec);
    const run = await h.start(WORKFLOW_ID, {});
    await h.driveUntil(async () => (await h.run(run.id)).status === 'completed');
    const settled = await h.run(run.id);
    expect(settled.status).toBe('completed');
    expect(settled.outputs).toMatchObject({
      out: {
        values: [{ v: 'ok', i: 0 }, null, { v: 'ok2', i: 2 }],
        errors: [
          {
            index: 1,
            error: {
              code: 'transform_failed',
              pathKey: 'root/foreach:fan[1]/transform:mk',
            },
          },
        ],
      },
    });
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

  test('nested loop iteration end does not complete an enclosing foreach item while loop is active', async () => {
    const h = createRuntimeHarness();
    h.agents.add('org-1', AGENT_ID, 'writer');
    let childCount = 0;
    const children: Array<{ pathKey: string; runId: string }> = [];
    h.agentSteps.onStart = (request) => {
      childCount += 1;
      const runId = `child-${childCount}`;
      children.push({ pathKey: request.stepPathKey, runId });
      return agentState('running', { runId, threadId: `thread-${childCount}`, output: null });
    };
    const loopBody = makeSpec({
      nodes: [
        startNode(),
        { id: 'writer', type: 'agent', agentId: AGENT_ID, prompt: 'write {{ item }}' },
        { id: 'loop_gate', type: 'transform', code: 'return { approved: false };' },
        endNode('end', { approved: '{{ steps.loop_gate.output.approved }}' }),
      ],
      edges: [edge('start', 'writer'), edge('writer', 'loop_gate'), edge('loop_gate', 'end')],
    });
    const waveBody = makeSpec({
      nodes: [
        startNode(),
        {
          id: 'writing',
          type: 'loop',
          body: loopBody.graph,
          until: 'steps.loop_gate.output.approved === true',
          maxIterations: 3,
          errorMode: 'fail-fast',
        },
        endNode('end', { iterations: '{{ steps.writing.output.iterations }}' }),
      ],
      edges: [edge('start', 'writing'), edge('writing', 'end', 'done')],
    });
    const spec = makeSpec({
      inputs: { type: 'object' },
      nodes: [
        startNode(),
        {
          id: 'waves',
          type: 'foreach',
          items: '["poland","lithuania"]',
          body: waveBody.graph,
          maxItems: 10,
          concurrency: 2,
          errorMode: 'collect-errors',
          streaming: false,
        },
        endNode('main', { waves: '{{ steps.waves.output }}' }),
      ],
      edges: [edge('start', 'waves'), edge('waves', 'main', 'done')],
    });
    h.registerWorkflow(WORKFLOW_ID, spec);
    const run = await h.start(WORKFLOW_ID, {});
    await h.tick();
    for (const child of [...children]) {
      h.agentSteps.setState(
        child.runId,
        agentState('completed', {
          runId: child.runId,
          threadId: `thread-${child.runId}`,
          output: { ok: true },
        }),
      );
    }
    await h.tick();
    await h.tick();
    expect((await h.run(run.id)).status).toBe('running');
    const loopStep = await h.step(run.id, 'root/foreach:waves[0]/loop:writing');
    expect(loopStep.status).toBe('running');
    expect(loopStep.settledAt).toBeNull();
    const iterationOneWriter = await h.step(
      run.id,
      'root/foreach:waves[0]/loop:writing[1]/agent:writer',
    );
    expect(iterationOneWriter.status).toBe('running');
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
