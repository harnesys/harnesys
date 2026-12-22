import { describe, expect, test } from 'bun:test';
import type { SessionEvent } from '@harnesys/studio-shared';
import { collectGraphTraceRuns } from './graph-trace';

function ev(partial: Record<string, unknown>): SessionEvent {
  return partial as never;
}

function trace(runId: string, partial: Record<string, unknown>): SessionEvent {
  return ev({ type: 'graph.trace', runId, ...partial });
}

function usage(
  runId: string,
  model: string,
  promptTokens: number,
  generatedTokens: number,
  extra: Record<string, unknown> = {},
): SessionEvent {
  return ev({
    type: 'model.usage',
    runId,
    usage: { model, promptTokens, generatedTokens },
    ...extra,
  });
}

describe('collectGraphTraceRuns', () => {
  test('ignores runs without trace events and builds steps with edges', () => {
    const events: SessionEvent[] = [
      ev({ type: 'user', text: 'hi', runId: 'plain' }),
      trace('run-1', { phase: 'node.started', nodeId: 'start', nodeType: 'core:start' }),
      trace('run-1', {
        phase: 'node.completed',
        nodeId: 'start',
        nodeType: 'core:start',
        status: 'ok',
        durationMs: 4,
      }),
      trace('run-1', { phase: 'edge', fromNodeId: 'start', toNodeId: 'think' }),
      trace('run-1', { phase: 'node.started', nodeId: 'think', nodeType: 'llm:generate' }),
      usage('run-1', 'fast-model', 100, 20),
      trace('run-1', {
        phase: 'node.completed',
        nodeId: 'think',
        nodeType: 'llm:generate',
        status: 'ok',
        durationMs: 1200,
      }),
      trace('run-1', {
        phase: 'edge',
        fromNodeId: 'think',
        toNodeId: 'end',
        when: '$output.finishReason = "stop"',
      }),
      ev({ type: 'run.completed', runId: 'run-1' }),
    ];
    const runs = collectGraphTraceRuns(events);
    expect(runs).toHaveLength(1);
    const run = runs[0];
    expect(run?.runId).toBe('run-1');
    expect(run?.completed).toBe(true);
    expect(run?.steps.map((step) => step.nodeId)).toEqual(['start', 'think']);
    expect(run?.steps[0]?.edge).toEqual({ toNodeId: 'think' });
    expect(run?.steps[1]).toMatchObject({
      status: 'ok',
      durationMs: 1200,
      edge: { toNodeId: 'end', when: '$output.finishReason = "stop"' },
    });
    expect(run?.steps[1]?.usage).toEqual([
      { model: 'fast-model', promptTokens: 100, generatedTokens: 20 },
    ]);
  });

  test('keeps loop iterations as separate steps and route decision details', () => {
    const events: SessionEvent[] = [
      trace('r', { phase: 'node.started', nodeId: 'route', nodeType: 'control:route' }),
      usage('r', 'decider', 10, 0, { purpose: 'graph.route', costUsd: 0.001 }),
      trace('r', {
        phase: 'node.completed',
        nodeId: 'route',
        nodeType: 'control:route',
        status: 'ok',
        route: 'complex',
        confidence: 0.9,
        model: 'decider',
        durationMs: 50,
      }),
      trace('r', {
        phase: 'edge',
        fromNodeId: 'route',
        toNodeId: 'think',
        when: '$output.route = "complex"',
      }),
      trace('r', { phase: 'node.started', nodeId: 'think', nodeType: 'llm:generate' }),
      trace('r', { phase: 'node.completed', nodeId: 'think', nodeType: 'llm:generate' }),
      trace('r', { phase: 'node.started', nodeId: 'think', nodeType: 'llm:generate' }),
      trace('r', { phase: 'node.completed', nodeId: 'think', nodeType: 'llm:generate' }),
    ];
    const [run] = collectGraphTraceRuns(events);
    expect(run?.steps).toHaveLength(3);
    expect(run?.steps[0]).toMatchObject({
      nodeId: 'route',
      route: 'complex',
      confidence: 0.9,
      model: 'decider',
      edge: { toNodeId: 'think', when: '$output.route = "complex"' },
    });
    expect(run?.steps[0]?.usage).toEqual([
      {
        model: 'decider',
        promptTokens: 10,
        generatedTokens: 0,
        costUsd: 0.001,
        purpose: 'graph.route',
      },
    ]);
  });

  test('marks the open step failed when the run errors out', () => {
    const events: SessionEvent[] = [
      trace('r', { phase: 'node.started', nodeId: 'think', nodeType: 'llm:generate' }),
      ev({ type: 'error', runId: 'r', code: 'provider_error', message: 'boom' }),
    ];
    const [run] = collectGraphTraceRuns(events);
    expect(run?.failed).toBe('boom');
    expect(run?.steps[0]?.status).toBe('error');
    expect(run?.steps[0]?.error).toBe('boom');
  });
});
