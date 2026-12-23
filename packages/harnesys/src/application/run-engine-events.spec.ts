import { describe, expect, test } from 'bun:test';
import type { Event } from '../domain/snapshot.ts';
import { eventToSessionEvent } from './run-engine-events.ts';
import { needsImmediateJournalFlush } from './run-engine-segment.ts';

function graphEvent(type: string, metadata: Record<string, unknown>): Event {
  return {
    eventId: 'e1',
    type,
    timestamp: 1,
    sessionId: 's',
    runId: 'r',
    agentId: 'a',
    sequence: 1,
    metadata,
  };
}

describe('eventToSessionEvent replay fields', () => {
  test('keeps assistant body on model usage', () => {
    const out = eventToSessionEvent(
      graphEvent('model.completed', {
        text: 'hello',
        toolCalls: [{ id: 'c1', name: 'sh', args: {} }],
        finishReason: 'tool-calls',
        usage: { inputTokens: 1, outputTokens: 2 },
      }),
    );
    expect(out).toMatchObject({
      type: 'model.usage',
      text: 'hello',
      finishReason: 'tool-calls',
      toolCalls: [{ id: 'c1', name: 'sh', args: {} }],
    });
  });

  test('emits model.usage with zero tokens when provider omits usage', () => {
    const out = eventToSessionEvent(
      graphEvent('model.completed', {
        model: 'gemma4:31b-cloud',
        text: 'hi',
        finishReason: 'stop',
        durationMs: 12,
      }),
    );
    expect(out).toMatchObject({
      type: 'model.usage',
      text: 'hi',
      usage: {
        model: 'gemma4:31b-cloud',
        promptTokens: 0,
        generatedTokens: 0,
        durationMs: 12,
      },
    });
  });

  test('keeps presented tool message on completion', () => {
    const out = eventToSessionEvent(
      graphEvent('tool.completed', {
        toolCallId: 'c1',
        name: 'sh',
        output: 'raw',
        message: 'shown',
      }),
    );
    expect(out).toMatchObject({ type: 'tool', phase: 'completed', message: 'shown' });
  });

  test('carries the write side effect on tool events and drops unknown values', () => {
    const out = eventToSessionEvent(
      graphEvent('tool.completed', {
        toolCallId: 'c1',
        name: 'upload',
        output: '201',
        sideEffect: 'write',
      }),
    );
    expect(out).toMatchObject({ type: 'tool', phase: 'completed', sideEffect: 'write' });
    const bad = eventToSessionEvent(
      graphEvent('tool.failed', { toolCallId: 'c2', name: 'sh', sideEffect: 'not-a-kind' }),
    );
    if (bad === null || bad.type !== 'tool') {
      throw new Error('expected a tool session event');
    }
    expect(bad.sideEffect).toBeUndefined();
  });

  test('keeps compaction summary', () => {
    const out = eventToSessionEvent(
      graphEvent('compaction.completed', { id: 'a1', reason: 'threshold', summary: 'old work' }),
    );
    expect(out).toMatchObject({ type: 'compaction', id: 'a1', summary: 'old work' });
  });

  test('maps the compaction message count onto coveredTotal', () => {
    const out = eventToSessionEvent(
      graphEvent('compaction.completed', { id: 'a1', coveredUntil: 4, messageCount: 12 }),
    );
    expect(out).toMatchObject({ type: 'compaction', coveredUntil: 4, coveredTotal: 12 });
  });

  test('maps compaction.started to a running progress marker', () => {
    const out = eventToSessionEvent(
      graphEvent('compaction.started', {
        id: 'a1',
        reason: 'manual',
        coveredFrom: 2,
        coveredUntil: 7,
      }),
    );
    expect(out).toMatchObject({
      type: 'compaction.progress',
      id: 'a1',
      phase: 'started',
      reason: 'manual',
      coveredFrom: 2,
      coveredUntil: 7,
    });
  });

  test('maps compaction.failed to a failed progress marker and drops idless failures', () => {
    expect(
      eventToSessionEvent(graphEvent('compaction.failed', { id: 'a1', error: 'boom' })),
    ).toMatchObject({
      type: 'compaction.progress',
      id: 'a1',
      phase: 'failed',
      message: 'boom',
    });
    expect(eventToSessionEvent(graphEvent('compaction.failed', { error: 'boom' }))).toBeNull();
  });

  test('keeps the generated image count on model usage', () => {
    const out = eventToSessionEvent(
      graphEvent('model.completed', {
        model: 'google/gemini-4-argon',
        text: 'image',
        usage: { inputTokens: 10, outputTokens: 20, images: 2 },
      }),
    );
    expect(out).toMatchObject({ type: 'model.usage', usage: { images: 2 } });
  });

  test('falls back to image_count when images is missing', () => {
    const out = eventToSessionEvent(
      graphEvent('model.completed', {
        model: 'google/gemini-4-argon',
        text: 'image',
        usage: { inputTokens: 10, outputTokens: 20, image_count: 3 },
      }),
    );
    expect(out).toMatchObject({ type: 'model.usage', usage: { images: 3 } });
  });
  test('carries kind and purpose from the route node metadata', () => {
    const out = eventToSessionEvent(
      graphEvent('model.completed', {
        model: 'openrouter/decision',
        modelKind: 'decision',
        kind: 'decision',
        purpose: 'graph.route',
        usage: { inputTokens: 10, outputTokens: 0 },
      }),
    );
    expect(out).toMatchObject({ type: 'model.usage', kind: 'decision', purpose: 'graph.route' });
  });

  test('drops unknown kind and purpose values instead of inventing one', () => {
    const out = eventToSessionEvent(
      graphEvent('model.completed', {
        model: 'openai/gpt-4o',
        kind: 'rerank',
        purpose: 'not.a.purpose',
        usage: { inputTokens: 10, outputTokens: 5 },
      }),
    );
    expect(out).not.toMatchObject({ kind: 'rerank' });
    expect(out === null ? 'null' : out.type).toBe('model.usage');
    expect(out !== null && Object.hasOwn(out, 'kind')).toBe(false);
    expect(out !== null && Object.hasOwn(out, 'purpose')).toBe(false);
  });
});

describe('agent spawn/complete session event fields', () => {
  test('preserves quotaSteps, agentName and workspace on agent.spawned', () => {
    const out = eventToSessionEvent(
      graphEvent('agent.spawned', {
        agentId: 'delegate',
        agentName: 'Verifier',
        spawnId: 'spawn-1',
        quotaSteps: 12,
        quotaTokens: 250000,
        taskInput: { x: 1 },
        workspace: { kind: 'thread' },
      }),
    );
    expect(out).toMatchObject({
      type: 'agent.spawned',
      agentId: 'delegate',
      agentName: 'Verifier',
      spawnId: 'spawn-1',
      quotaSteps: 12,
      quotaTokens: 250000,
      workspace: { kind: 'thread' },
    });
  });

  test('preserves delegate identity on agent.completed and agent.failed', () => {
    const completed = eventToSessionEvent(
      graphEvent('agent.completed', {
        agentId: 'delegate',
        agentName: 'Verifier',
        spawnId: 'spawn-1',
      }),
    );
    expect(completed).toEqual({
      type: 'agent.completed',
      agentId: 'delegate',
      agentName: 'Verifier',
      spawnId: 'spawn-1',
    });
    const failed = eventToSessionEvent(
      graphEvent('agent.failed', {
        agentId: 'delegate',
        agentName: 'Verifier',
        spawnId: 'spawn-1',
        code: 'model_error',
        message: 'down',
      }),
    );
    expect(failed).toMatchObject({
      type: 'agent.failed',
      agentId: 'delegate',
      agentName: 'Verifier',
      code: 'model_error',
      message: 'down',
    });
  });
});

describe('model.stats prompt cache fields', () => {
  test('keeps promptCacheKey and toolSetDigest when present', () => {
    const out = eventToSessionEvent(
      graphEvent('model.stats', {
        tools: 2,
        promptCacheKey: 'key-1',
        toolSetDigest: 'digest-1',
      }),
    );
    expect(out).toMatchObject({
      type: 'model.stats',
      promptCacheKey: 'key-1',
      toolSetDigest: 'digest-1',
    });
  });
});

describe('retry events', () => {
  test('keeps provider retry code and structured repair diagnostics', () => {
    const provider = eventToSessionEvent(
      graphEvent('model.retry', {
        attempt: 1,
        maxRetries: 6,
        delayMs: 10,
        message: 'retrying',
        code: 'provider_retry',
      }),
    );
    expect(provider).toMatchObject({ type: 'model.retry', code: 'provider_retry' });
    const repair = eventToSessionEvent(
      graphEvent('model.retry', {
        attempt: 1,
        maxRetries: 5,
        delayMs: 0,
        message: 'structured output invalid',
        code: 'structured_output_invalid',
        issues: [{ instancePath: '/score', message: 'must be integer' }],
      }),
    );
    expect(repair).toMatchObject({
      type: 'model.retry',
      code: 'structured_output_invalid',
      issues: [{ instancePath: '/score', message: 'must be integer' }],
    });
  });

  test('flushes model.usage immediately so cancellation cannot drop spent usage', () => {
    expect(needsImmediateJournalFlush({ type: 'model.usage', usage: {} } as never)).toBe(true);
    expect(needsImmediateJournalFlush({ type: 'model.chunk', text: 'x' } as never)).toBe(false);
    expect(needsImmediateJournalFlush({ type: 'model.retry' } as never)).toBe(true);
  });
});
