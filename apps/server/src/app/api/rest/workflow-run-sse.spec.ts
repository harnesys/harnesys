import { describe, expect, test } from 'bun:test';
import type { WorkflowNode } from '@harnesys/contracts';
import { agentState, nullLogger } from '../../application/workflows/runs/workflow-runtime.fakes.ts';
import { createRuntimeHarness } from '../../application/workflows/runs/workflow-runtime.fixture.ts';
import {
  AGENT_ID,
  edge,
  endNode,
  makeSpec,
  startNode,
  WORKFLOW_ID,
} from '../../application/workflows/runs/workflow-spec.fixtures.ts';
import { streamWorkflowRunSse } from './workflow-run-sse.ts';

function parseSse(text: string): Array<{ event: string; id?: string; data: unknown }> {
  const frames: Array<{ event: string; id?: string; data: unknown }> = [];
  for (const block of text.split('\n\n')) {
    const lines = block.split('\n').filter((line) => line.length > 0 && !line.startsWith(':'));
    if (lines.length === 0) {
      continue;
    }
    let event = 'message';
    let id: string | undefined;
    const data: string[] = [];
    for (const line of lines) {
      if (line.startsWith('event: ')) {
        event = line.slice('event: '.length);
      } else if (line.startsWith('id: ')) {
        id = line.slice('id: '.length);
      } else if (line.startsWith('data: ')) {
        data.push(line.slice('data: '.length));
      }
    }
    if (data.length > 0) {
      frames.push({
        event,
        ...(id === undefined ? {} : { id }),
        data: JSON.parse(data.join('\n')),
      });
    }
  }
  return frames;
}

describe('workflow run SSE', () => {
  test('streams snapshot, durable events with cursor and settled frame', async () => {
    const h = createRuntimeHarness();
    const spec = makeSpec({
      inputs: { type: 'object' },
      nodes: [startNode(), { id: 'double', type: 'transform', code: 'return 2;' }, endNode()],
      edges: [edge('start', 'double'), edge('double', 'end')],
    });
    h.registerWorkflow(WORKFLOW_ID, spec);
    const run = await h.start(WORKFLOW_ID, {});
    await h.driveUntil(async () => (await h.run(run.id)).status === 'completed');
    const response = streamWorkflowRunSse({
      orgId: h.orgId,
      runId: run.id,
      fromSeq: 0,
      follow: false,
      runs: h.runs,
      steps: h.steps,
      humanTasks: h.humanTaskRepo,
      events: h.eventRepo,
      runtimeEvents: h.runtimeEvents,
      log: h.logger,
    });
    expect(response.headers.get('Content-Type')).toContain('text/event-stream');
    const frames = parseSse(await response.text()).filter(
      (frame) => frame.event === 'workflow-run',
    );
    expect(frames.length).toBeGreaterThan(2);
    const snapshot = frames[0]?.data as { kind: string; run: { id: string }; steps: unknown[] };
    expect(snapshot.kind).toBe('snapshot');
    expect(snapshot.run.id).toBe(run.id);
    expect(snapshot.steps.length).toBeGreaterThan(0);
    const events = frames.filter((frame) => (frame.data as { kind: string }).kind === 'event');
    const seqs = events.map((frame) => (frame.data as { event: { seq: number } }).event.seq);
    expect(seqs).toEqual([...seqs].sort((a, b) => a - b));
    expect(seqs[0]).toBe(1);
    expect(frames[frames.length - 1]?.data).toMatchObject({
      kind: 'settled',
      runId: run.id,
      status: 'completed',
      outcome: 'completed',
      run: { id: run.id, status: 'completed' },
    });
  });

  test('sends resync ahead when cursor is beyond latest event and Last-Event-ID is supported', async () => {
    const h = createRuntimeHarness();
    const spec = makeSpec({
      inputs: { type: 'object' },
      nodes: [startNode(), endNode()],
      edges: [edge('start', 'end')],
    });
    h.registerWorkflow(WORKFLOW_ID, spec);
    const run = await h.start(WORKFLOW_ID, {});
    await h.driveUntil(async () => (await h.run(run.id)).status === 'completed');
    const response = streamWorkflowRunSse({
      orgId: h.orgId,
      runId: run.id,
      lastEventId: '999',
      follow: false,
      runs: h.runs,
      steps: h.steps,
      humanTasks: h.humanTaskRepo,
      events: h.eventRepo,
      log: h.logger,
    });
    const frames = parseSse(await response.text())
      .filter((frame) => frame.event === 'workflow-run')
      .map((frame) => frame.data as { kind: string; reason?: string });
    expect(frames[0]?.kind).toBe('snapshot');
    expect(frames.some((frame) => frame.kind === 'resync' && frame.reason === 'ahead')).toBe(true);
    expect(frames[frames.length - 1]?.kind).toBe('settled');
  });

  test('follow mode streams events until the run settles', async () => {
    const h = createRuntimeHarness();
    h.agents.add(h.orgId, AGENT_ID, 'Worker');
    const agent: WorkflowNode = {
      id: 'work',
      type: 'agent',
      agentId: AGENT_ID,
      prompt: 'run',
    };
    const spec = makeSpec({
      inputs: { type: 'object' },
      nodes: [startNode(), agent, endNode('end', { ok: '{{ steps.work.output.ok }}' })],
      edges: [edge('start', 'work'), edge('work', 'end')],
    });
    h.registerWorkflow(WORKFLOW_ID, spec);
    h.agentSteps.onStart = (request) =>
      agentState('queued', {
        threadId: `thread-${request.workflowRunId}`,
        runId: `child-${request.workflowRunId}`,
      });
    const run = await h.start(WORKFLOW_ID, {});
    const response = streamWorkflowRunSse({
      orgId: h.orgId,
      runId: run.id,
      fromSeq: 0,
      follow: true,
      runs: h.runs,
      steps: h.steps,
      humanTasks: h.humanTaskRepo,
      events: h.eventRepo,
      runtimeEvents: h.runtimeEvents,
      log: nullLogger(),
      pollMs: 20,
      keepAliveMs: 10_000,
    });
    const textPromise = response.text();
    await new Promise((resolve) => setTimeout(resolve, 20));
    await h.tick();
    h.agentSteps.setState(
      `child-${run.id}`,
      agentState('completed', {
        threadId: `thread-${run.id}`,
        runId: `child-${run.id}`,
        output: { ok: true },
      }),
    );
    await h.driveUntil(async () => (await h.run(run.id)).status === 'completed');
    const frames = parseSse(await textPromise)
      .filter((frame) => frame.event === 'workflow-run')
      .map((frame) => frame.data as { kind: string; status?: string });
    expect(frames[0]?.kind).toBe('snapshot');
    expect(frames.some((frame) => frame.kind === 'event')).toBe(true);
    expect(frames[frames.length - 1]).toMatchObject({
      kind: 'settled',
      status: 'completed',
    });
  });
});
