import { describe, expect, test } from 'bun:test';
import { createRuntimeHarness } from './workflow-runtime.fixture.ts';
import { edge, endNode, makeSpec, startNode, WORKFLOW_ID } from './workflow-spec.fixtures.ts';

describe('workflow container replay', () => {
  test('replayed graph after wait does not replay sync nodes or container inputs on nested steps', async () => {
    const h = createRuntimeHarness();
    const body = makeSpec({
      nodes: [
        startNode(),
        { id: 'inner_calc', type: 'transform', code: 'return { value: item + 1 };' },
        endNode('end', { value: '{{ steps.inner_calc.output.value }}' }),
      ],
      edges: [edge('start', 'inner_calc'), edge('inner_calc', 'end')],
    });
    const spec = makeSpec({
      inputs: {
        type: 'object',
        properties: { n: { type: 'number' }, items: { type: 'array' } },
        required: ['n', 'items'],
      },
      nodes: [
        startNode(),
        { id: 'seed', type: 'transform', code: 'return { value: inputs.n };' },
        {
          id: 'route',
          type: 'branch',
          cases: [{ id: 'go', when: 'steps.seed.output.value > 0' }],
        },
        {
          id: 'each',
          type: 'foreach',
          items: 'inputs.items',
          body: body.graph,
          maxItems: 4096,
          concurrency: 1,
          errorMode: 'fail-fast',
          streaming: false,
        },
        { id: 'pause', type: 'wait', waitFor: { kind: 'timer', durationMs: 1_000 } },
        endNode('end', { items: '{{ steps.each.output }}' }),
      ],
      edges: [
        edge('start', 'seed'),
        edge('seed', 'route'),
        edge('route', 'each', 'case:go'),
        edge('each', 'pause', 'done'),
        edge('pause', 'end'),
      ],
    });
    h.registerWorkflow(WORKFLOW_ID, spec);
    const run = await h.start(WORKFLOW_ID, { n: 1, items: [1, 2] });
    await h.driveUntil(async () => (await h.run(run.id)).status === 'waiting');
    expect((await h.run(run.id)).status).toBe('waiting');
    await h.tick(1_000);
    await h.driveUntil(async () => (await h.run(run.id)).status === 'completed');
    const settled = await h.run(run.id);
    expect(settled.status).toBe('completed');
    expect(settled.outputs).toEqual({ items: [{ value: 2 }, { value: 3 }] });

    for (const pathKey of ['root/transform:seed', 'root/branch:route']) {
      const step = await h.step(run.id, pathKey);
      expect(step.status).toBe('ok');
      expect(step.currentAttempt).toBe(1);
      expect(await h.steps.listAttempts(step.id)).toHaveLength(1);
      const input = step.input as { steps?: Record<string, unknown> };
      expect(input.steps).not.toHaveProperty('inner_calc');
    }
    const containerSucceeded = (await h.runEvents(run.id)).filter(
      (event) =>
        event.type === 'step.succeeded' && (event.payload as { nodeId?: string }).nodeId === 'each',
    );
    expect(containerSucceeded).toHaveLength(1);
  });

  test('container bodies still see outer-scope steps in expressions', async () => {
    const h = createRuntimeHarness();
    const foreachBody = makeSpec({
      nodes: [
        startNode(),
        { id: 'add', type: 'transform', code: 'return { value: steps.base.output.n + item };' },
        endNode('end', { value: '{{ steps.add.output.value }}' }),
      ],
      edges: [edge('start', 'add'), edge('add', 'end')],
    });
    const loopBody = makeSpec({
      nodes: [
        startNode(),
        {
          id: 'inc',
          type: 'transform',
          code: 'return { value: steps.base.output.n + iteration };',
        },
        endNode('end', { value: '{{ steps.inc.output.value }}' }),
      ],
      edges: [edge('start', 'inc'), edge('inc', 'end')],
    });
    const branchBody = makeSpec({
      nodes: [
        startNode(),
        { id: 'from_base', type: 'transform', code: 'return { value: steps.base.output.n };' },
        endNode('end', { value: '{{ steps.from_base.output.value }}' }),
      ],
      edges: [edge('start', 'from_base'), edge('from_base', 'end')],
    });
    const spec = makeSpec({
      inputs: { type: 'object' },
      nodes: [
        startNode(),
        { id: 'base', type: 'transform', code: 'return { n: 10 };' },
        {
          id: 'each',
          type: 'foreach',
          items: '[1, 2]',
          body: foreachBody.graph,
          maxItems: 4096,
          concurrency: 1,
          errorMode: 'fail-fast',
          streaming: false,
        },
        {
          id: 'loop',
          type: 'loop',
          body: loopBody.graph,
          until: 'steps.inc.output.value >= 12',
          maxIterations: 5,
          errorMode: 'fail-fast',
        },
        {
          id: 'par',
          type: 'parallel',
          branches: [
            { id: 'a', graph: branchBody.graph },
            { id: 'b', graph: branchBody.graph },
          ],
          errorMode: 'fail-fast',
        },
        endNode('end', {
          each: '{{ steps.each.output }}',
          loop: '{{ steps.loop.output.iterations }}',
          par: '{{ steps.par.output }}',
        }),
      ],
      edges: [
        edge('start', 'base'),
        edge('base', 'each'),
        edge('each', 'loop', 'done'),
        edge('loop', 'par', 'done'),
        edge('par', 'end', 'done'),
      ],
    });
    h.registerWorkflow(WORKFLOW_ID, spec);
    const run = await h.start(WORKFLOW_ID, {});
    await h.driveUntil(async () => (await h.run(run.id)).status === 'completed');
    expect((await h.run(run.id)).outputs).toEqual({
      each: [{ value: 11 }, { value: 12 }],
      loop: [{ value: 10 }, { value: 11 }, { value: 12 }],
      par: { a: { value: 10 }, b: { value: 10 } },
    });
  });

  test('loop keeps all iterations when resuming after a downstream wait', async () => {
    const h = createRuntimeHarness();
    const body = makeSpec({
      nodes: [
        startNode(),
        {
          id: 'loop_calc',
          type: 'transform',
          code: 'return { value: iteration + 1, done: iteration + 1 >= 3 };',
        },
        endNode('end', {
          value: '{{ steps.loop_calc.output.value }}',
          done: '{{ steps.loop_calc.output.done }}',
        }),
      ],
      edges: [edge('start', 'loop_calc'), edge('loop_calc', 'end')],
    });
    const spec = makeSpec({
      inputs: { type: 'object' },
      nodes: [
        startNode(),
        { id: 'seed', type: 'transform', code: 'return { ok: true };' },
        {
          id: 'retry',
          type: 'loop',
          body: body.graph,
          until: 'steps.loop_calc.output.done === true',
          maxIterations: 5,
          errorMode: 'fail-fast',
        },
        { id: 'pause', type: 'wait', waitFor: { kind: 'timer', durationMs: 1_000 } },
        endNode('end', {
          iterations: '{{ steps.retry.output.iterations }}',
          exhausted: '{{ steps.retry.output.exhausted }}',
        }),
      ],
      edges: [
        edge('start', 'seed'),
        edge('seed', 'retry'),
        edge('retry', 'pause', 'done'),
        edge('pause', 'end'),
      ],
    });
    h.registerWorkflow(WORKFLOW_ID, spec);
    const run = await h.start(WORKFLOW_ID, {});
    await h.driveUntil(async () => (await h.run(run.id)).status === 'waiting');
    await h.tick(1_000);
    await h.driveUntil(async () => (await h.run(run.id)).status === 'completed');
    const settled = await h.run(run.id);
    expect(settled.status).toBe('completed');
    expect(settled.outputs).toEqual({
      iterations: [
        { value: 1, done: false },
        { value: 2, done: false },
        { value: 3, done: true },
      ],
      exhausted: false,
    });
    const loopStep = await h.step(run.id, 'root/loop:retry');
    expect(loopStep.status).toBe('ok');
    expect(loopStep.output).toEqual({
      iterations: [
        { value: 1, done: false },
        { value: 2, done: false },
        { value: 3, done: true },
      ],
      exhausted: false,
    });
    const seedStep = await h.step(run.id, 'root/transform:seed');
    expect(seedStep.currentAttempt).toBe(1);
    expect(await h.steps.listAttempts(seedStep.id)).toHaveLength(1);
    const loopSucceeded = (await h.runEvents(run.id)).filter(
      (event) =>
        event.type === 'step.succeeded' &&
        (event.payload as { nodeId?: string }).nodeId === 'retry',
    );
    expect(loopSucceeded).toHaveLength(1);
  });

  test('loop decisions only see steps from the current or earlier iterations on resume', async () => {
    const h = createRuntimeHarness();
    const body = makeSpec({
      nodes: [
        startNode(),
        {
          id: 'inc',
          type: 'transform',
          code: 'return { value: iteration + 1 };',
        },
        { id: 'pause', type: 'wait', waitFor: { kind: 'timer', durationMs: 1_000 } },
        endNode('end', { value: '{{ steps.inc.output.value }}' }),
      ],
      edges: [edge('start', 'inc'), edge('inc', 'pause'), edge('pause', 'end')],
    });
    const spec = makeSpec({
      inputs: { type: 'object' },
      nodes: [
        startNode(),
        {
          id: 'retry',
          type: 'loop',
          body: body.graph,
          until: 'steps.inc.output.value >= 3',
          maxIterations: 5,
          errorMode: 'fail-fast',
        },
        endNode('end', {
          iterations: '{{ steps.retry.output.iterations }}',
          exhausted: '{{ steps.retry.output.exhausted }}',
        }),
      ],
      edges: [edge('start', 'retry'), edge('retry', 'end', 'done')],
    });
    h.registerWorkflow(WORKFLOW_ID, spec);
    const run = await h.start(WORKFLOW_ID, {});
    await h.driveUntil(async () => (await h.run(run.id)).status === 'completed', {
      advanceMs: 1_000,
      maxTicks: 30,
    });
    const settled = await h.run(run.id);
    expect(settled.status).toBe('completed');
    expect(settled.outputs).toEqual({
      iterations: [{ value: 1 }, { value: 2 }, { value: 3 }],
      exhausted: false,
    });
    const loopStep = await h.step(run.id, 'root/loop:retry');
    expect(loopStep.status).toBe('ok');
    expect(loopStep.output).toEqual({
      iterations: [{ value: 1 }, { value: 2 }, { value: 3 }],
      exhausted: false,
    });
  });
});
