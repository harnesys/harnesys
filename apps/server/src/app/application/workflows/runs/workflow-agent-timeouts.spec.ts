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

function agentTimeoutSpec() {
  return makeSpec({
    inputs: { type: 'object' },
    nodes: [
      startNode(),
      {
        id: 'work',
        type: 'agent',
        agentId: AGENT_ID,
        prompt: 'work',
        timeoutMs: 10_000,
      },
      endNode('end', { ok: '{{ steps.work.output.ok }}' }),
    ],
    edges: [edge('start', 'work'), edge('work', 'end')],
  });
}

describe('workflow agent timeouts and step usage', () => {
  test('late completion times out with usage while early completion stays ok', async () => {
    const late = createRuntimeHarness();
    late.agents.add(late.orgId, AGENT_ID, 'Worker');
    const lateStartedMs = late.clock.nowMs();
    late.agentSteps.onStart = (request) =>
      agentState('running', {
        threadId: `t-${request.workflowRunId}`,
        runId: `r-${request.workflowRunId}`,
      });
    late.agentSteps.onInspect = ({ runId, threadId }) =>
      agentState('completed', {
        threadId: threadId ?? '',
        runId,
        output: { ok: true },
        completedAt: new Date(lateStartedMs + 11_001).toISOString(),
        usage: {
          modelCalls: 1,
          inputTokens: 20,
          outputTokens: 10,
          cacheReadTokens: 2,
          cacheWriteTokens: 1,
          costUsd: 0.5,
        },
      });
    late.registerWorkflow(WORKFLOW_ID, agentTimeoutSpec());
    const lateRun = await late.start(WORKFLOW_ID, {});
    await late.tick();
    late.clock.advance(11_000);
    await late.driveUntil(async () => (await late.run(lateRun.id)).status === 'failed');
    const lateSettled = await late.run(lateRun.id);
    expect(lateSettled.status).toBe('failed');
    expect(lateSettled.error).toMatchObject({
      code: 'agent_failed',
      details: { timeoutMs: 10_000 },
    });
    expect(lateSettled.usage).toMatchObject({
      usd: 0.5,
      tokens: 30,
      steps: 1,
      agentCalls: 1,
      cacheReadTokens: 2,
      cacheWriteTokens: 1,
    });
    const lateStep = await late.step(lateRun.id, 'root/agent:work');
    expect(lateStep.status).toBe('failed');
    expect(lateStep.error).toMatchObject({
      code: 'agent_failed',
      details: { timeoutMs: 10_000 },
    });
    const lateAttempts = await late.steps.listAttempts(lateStep.id);
    expect(lateAttempts[0]).toMatchObject({
      status: 'timeout',
      costUsd: 0.5,
      tokens: 30,
      cacheReadTokens: 2,
      cacheWriteTokens: 1,
    });

    const early = createRuntimeHarness();
    early.agents.add(early.orgId, AGENT_ID, 'Worker');
    const earlyStartedMs = early.clock.nowMs();
    early.agentSteps.onStart = (request) =>
      agentState('running', {
        threadId: `t-${request.workflowRunId}`,
        runId: `r-${request.workflowRunId}`,
      });
    early.agentSteps.onInspect = ({ runId, threadId }) =>
      agentState('completed', {
        threadId: threadId ?? '',
        runId,
        output: { ok: true },
        completedAt: new Date(earlyStartedMs + 5_000).toISOString(),
        usage: {
          modelCalls: 1,
          inputTokens: 10,
          outputTokens: 5,
          cacheReadTokens: 0,
          cacheWriteTokens: 0,
          costUsd: 0.25,
        },
      });
    early.registerWorkflow(WORKFLOW_ID, agentTimeoutSpec());
    const earlyRun = await early.start(WORKFLOW_ID, {});
    await early.tick();
    early.clock.advance(11_000);
    await early.driveUntil(async () => (await early.run(earlyRun.id)).status === 'completed');
    const earlySettled = await early.run(earlyRun.id);
    expect(earlySettled.status).toBe('completed');
    expect(earlySettled.outputs).toEqual({ ok: true });
    expect(earlySettled.usage).toMatchObject({ usd: 0.25, tokens: 15, steps: 1, agentCalls: 1 });
    const earlyStep = await early.step(earlyRun.id, 'root/agent:work');
    expect(earlyStep.status).toBe('ok');
    expect((await early.steps.listAttempts(earlyStep.id))[0]?.status).toBe('ok');
  });

  test('running timeout falls back to inspected child run usage without doubling', async () => {
    const h = createRuntimeHarness();
    h.agents.add(h.orgId, AGENT_ID, 'Worker');
    h.agentSteps.onStart = (request) =>
      agentState('running', {
        threadId: `t-${request.workflowRunId}`,
        runId: `r-${request.workflowRunId}`,
      });
    h.agentSteps.onInspect = ({ runId, threadId }) => {
      if (h.agentSteps.cancels.length > 0) {
        return agentState('cancelled', {
          threadId: threadId ?? '',
          runId,
          reason: 'workflow step timeout',
          usage: {
            modelCalls: 1,
            inputTokens: 40,
            outputTokens: 10,
            cacheReadTokens: 4,
            cacheWriteTokens: 2,
            costUsd: 0.75,
          },
        });
      }
      return agentState('running', { threadId: threadId ?? '', runId });
    };
    h.registerWorkflow(WORKFLOW_ID, agentTimeoutSpec());
    const run = await h.start(WORKFLOW_ID, {});
    await h.tick();
    h.clock.advance(10_000);
    await h.driveUntil(async () => (await h.run(run.id)).status === 'failed');
    expect(h.agentSteps.cancels).toHaveLength(1);
    const settled = await h.run(run.id);
    expect(settled.status).toBe('failed');
    expect(settled.usage).toMatchObject({
      usd: 0.75,
      tokens: 50,
      steps: 1,
      agentCalls: 1,
      cacheReadTokens: 4,
      cacheWriteTokens: 2,
    });
    const step = await h.step(run.id, 'root/agent:work');
    const attempts = await h.steps.listAttempts(step.id);
    expect(attempts[0]).toMatchObject({
      status: 'timeout',
      costUsd: 0.75,
      tokens: 50,
      cacheReadTokens: 4,
      cacheWriteTokens: 2,
    });
  });

  test('usage.steps counts executed leaf steps and containers, excluding start/end', async () => {
    const h = createRuntimeHarness();
    const branch = (id: string) =>
      makeSpec({
        nodes: [
          startNode(),
          { id: `work_${id}`, type: 'transform', code: `return { id: '${id}' };` },
          endNode(),
        ],
        edges: [edge('start', `work_${id}`), edge(`work_${id}`, 'end')],
      });
    const spec = makeSpec({
      inputs: { type: 'object' },
      nodes: [
        startNode(),
        { id: 'pre', type: 'transform', code: 'return { ok: true };' },
        {
          id: 'par',
          type: 'parallel',
          branches: [
            { id: 'a', graph: branch('a').graph },
            { id: 'b', graph: branch('b').graph },
          ],
          errorMode: 'fail-fast',
        },
        endNode(),
      ],
      edges: [
        edge('start', 'pre'),
        edge('pre', 'par'),
        edge('par', 'end', 'done'),
        edge('par', 'end', 'error', 'err'),
      ],
    });
    h.registerWorkflow(WORKFLOW_ID, spec);
    const run = await h.start(WORKFLOW_ID, {});
    await h.driveUntil(async () => (await h.run(run.id)).status === 'completed');
    const settled = await h.run(run.id);
    expect(settled.status).toBe('completed');
    expect(settled.usage.steps).toBe(4);
  });
});
