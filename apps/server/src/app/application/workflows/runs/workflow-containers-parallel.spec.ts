import { describe, expect, test } from 'bun:test';
import { createRuntimeHarness } from './workflow-runtime.fixture.ts';
import { edge, endNode, makeSpec, startNode, WORKFLOW_ID } from './workflow-spec.fixtures.ts';

describe('workflow parallel and fail-fast containers', () => {
  test('parallel branches run concurrently and keep usage updates', async () => {
    const h = createRuntimeHarness();
    let active = 0;
    let maxActive = 0;
    h.scripts.onExecute = async () => {
      active += 1;
      maxActive = Math.max(maxActive, active);
      await new Promise((resolve) => setTimeout(resolve, 200));
      active -= 1;
      return {
        status: 'ok',
        exitCode: 0,
        stdout: JSON.stringify({ done: true }),
        stderr: '',
        durationMs: 200,
      };
    };
    const branch = makeSpec({
      nodes: [
        startNode(),
        { id: 'work', type: 'script', command: 'sleep 2', shell: 'bash', timeoutS: 10 },
        endNode('end', { done: '{{ steps.work.output.done }}' }),
      ],
      edges: [edge('start', 'work'), edge('work', 'end')],
    });
    const spec = makeSpec({
      inputs: { type: 'object' },
      nodes: [
        startNode(),
        {
          id: 'par',
          type: 'parallel',
          branches: [
            { id: 'left', graph: branch.graph },
            { id: 'right', graph: branch.graph },
          ],
          errorMode: 'fail-fast',
        },
        endNode('end', { par: '{{ steps.par.output }}' }),
      ],
      edges: [edge('start', 'par'), edge('par', 'end', 'done')],
    });
    h.registerWorkflow(WORKFLOW_ID, spec);
    const startedAt = Date.now();
    const run = await h.start(WORKFLOW_ID, {});
    await h.driveUntil(async () => (await h.run(run.id)).status === 'completed');
    const elapsed = Date.now() - startedAt;
    const settled = await h.run(run.id);
    expect(settled.outputs).toEqual({ par: { left: { done: true }, right: { done: true } } });
    expect(maxActive).toBe(2);
    expect(elapsed).toBeLessThan(380);
    expect(settled.usage.steps).toBe(3);
  });

  test('parallel fail-fast error edge exposes partial values and errors', async () => {
    const h = createRuntimeHarness();
    const goodBranch = makeSpec({
      nodes: [
        startNode(),
        { id: 'ok', type: 'transform', code: 'return { v: "good" };' },
        endNode('end', { out: '{{ steps.ok.output.v }}' }),
      ],
      edges: [edge('start', 'ok'), edge('ok', 'end')],
    });
    const badBranch = makeSpec({
      nodes: [
        startNode(),
        {
          id: 'bad',
          type: 'transform',
          code: 'throw new Error("branch boom");',
          onError: 'error-edge',
        },
        endNode('end'),
      ],
      edges: [edge('start', 'bad'), edge('bad', 'end', 'out'), edge('bad', 'end', 'error')],
    });
    const spec = makeSpec({
      inputs: { type: 'object' },
      nodes: [
        startNode(),
        {
          id: 'par',
          type: 'parallel',
          branches: [
            { id: 'good', graph: goodBranch.graph },
            { id: 'bad', graph: badBranch.graph },
          ],
          errorMode: 'fail-fast',
          onError: 'error-edge',
        },
        {
          id: 'collect',
          type: 'transform',
          code: 'return { values: ctx.steps.par.output.values, errors: ctx.steps.par.output.errors.map((e) => ({ branch: e.branchId, code: e.error.code, pathKey: e.error.pathKey })) };',
        },
        endNode('ok_end'),
        endNode('err_end', { report: '{{ steps.collect.output }}' }),
      ],
      edges: [
        edge('start', 'par'),
        edge('par', 'ok_end', 'done'),
        edge('par', 'collect', 'error'),
        edge('collect', 'err_end'),
      ],
    });
    h.registerWorkflow(WORKFLOW_ID, spec);
    const run = await h.start(WORKFLOW_ID, {});
    await h.driveUntil(async () => (await h.run(run.id)).status === 'completed');
    const settled = await h.run(run.id);
    expect(settled.outputs).toEqual({
      report: {
        values: { good: { out: 'good' }, bad: null },
        errors: [
          {
            branch: 'bad',
            code: 'transform_failed',
            pathKey: 'root/parallel:par/branch:bad/transform:bad',
          },
        ],
      },
    });
    const parStep = await h.step(run.id, 'root/parallel:par');
    expect(parStep.status).toBe('failed');
    expect(parStep.output).toMatchObject({
      values: { good: { out: 'good' }, bad: null },
      errors: [
        {
          branchId: 'bad',
          error: {
            code: 'transform_failed',
            pathKey: 'root/parallel:par/branch:bad/transform:bad',
          },
        },
      ],
    });
    expect(parStep.error?.details).toMatchObject({ partial: parStep.output });
    const detail = await h.getRun.execute({ orgId: h.orgId, runId: run.id });
    expect(detail.failedSteps?.map((step) => step.pathKey)).toEqual([
      'root/parallel:par/branch:bad/transform:bad',
    ]);
  });

  test('foreach fail-fast error edge exposes partial values and errors', async () => {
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
          items: '["ok","bad","later"]',
          body: body.graph,
          maxItems: 10,
          concurrency: 1,
          errorMode: 'fail-fast',
          streaming: false,
          onError: 'error-edge',
        },
        {
          id: 'collect',
          type: 'transform',
          code: 'return { values: ctx.steps.fan.output.values, errors: ctx.steps.fan.output.errors.map((e) => ({ index: e.index, code: e.error.code, pathKey: e.error.pathKey })) };',
        },
        endNode('ok_end'),
        endNode('err_end', { report: '{{ steps.collect.output }}' }),
      ],
      edges: [
        edge('start', 'fan'),
        edge('fan', 'ok_end', 'done'),
        edge('fan', 'collect', 'error'),
        edge('collect', 'err_end'),
      ],
    });
    h.registerWorkflow(WORKFLOW_ID, spec);
    const run = await h.start(WORKFLOW_ID, {});
    await h.driveUntil(async () => (await h.run(run.id)).status === 'completed');
    const settled = await h.run(run.id);
    expect(settled.outputs).toEqual({
      report: {
        values: [{ v: 'ok', i: 0 }, null, null],
        errors: [
          {
            index: 1,
            code: 'transform_failed',
            pathKey: 'root/foreach:fan[1]/transform:mk',
          },
        ],
      },
    });
    const fanStep = await h.step(run.id, 'root/foreach:fan');
    expect(fanStep.status).toBe('failed');
    expect(fanStep.output).toMatchObject({
      values: [{ v: 'ok', i: 0 }, null, null],
      errors: [
        {
          index: 1,
          error: {
            code: 'transform_failed',
            pathKey: 'root/foreach:fan[1]/transform:mk',
          },
        },
      ],
    });
    const detail = await h.getRun.execute({ orgId: h.orgId, runId: run.id });
    expect(detail.failedSteps?.map((step) => step.pathKey)).toEqual([
      'root/foreach:fan[1]/transform:mk',
    ]);
  });

  test('parallel container records an aggregate attempt and branch step timelines', async () => {
    const h = createRuntimeHarness();
    const branch = (id: string) =>
      makeSpec({
        nodes: [
          startNode(),
          { id, type: 'transform', code: `return { branch: "${id}" };` },
          endNode('end', { out: `{{ steps.${id}.output.branch }}` }),
        ],
        edges: [edge('start', id), edge(id, 'end')],
      });
    const spec = makeSpec({
      inputs: { type: 'object' },
      nodes: [
        startNode(),
        {
          id: 'par',
          type: 'parallel',
          branches: [
            { id: 'left', graph: branch('left').graph },
            { id: 'right', graph: branch('right').graph },
          ],
          errorMode: 'fail-fast',
        },
        endNode('end', { par: '{{ steps.par.output }}' }),
      ],
      edges: [edge('start', 'par'), edge('par', 'end', 'done')],
    });
    h.registerWorkflow(WORKFLOW_ID, spec);
    const run = await h.start(WORKFLOW_ID, {});
    await h.driveUntil(async () => (await h.run(run.id)).status === 'completed');
    const parStep = await h.step(run.id, 'root/parallel:par');
    const parAttempts = await h.steps.listAttempts(parStep.id);
    expect(parStep.currentAttempt).toBe(1);
    expect(parAttempts).toHaveLength(1);
    expect(parAttempts[0]).toMatchObject({
      attempt: 1,
      status: 'ok',
      error: null,
      settledAt: expect.any(String),
      durationMs: expect.any(Number),
    });
    for (const branchId of ['left', 'right']) {
      const step = await h.step(
        run.id,
        `root/parallel:par/branch:${branchId}/transform:${branchId}`,
      );
      const attempts = await h.steps.listAttempts(step.id);
      expect(step.status).toBe('ok');
      expect(attempts).toHaveLength(1);
      expect(attempts[0]?.status).toBe('ok');
      expect(attempts[0]?.settledAt).not.toBeNull();
    }
  });
});
