import { describe, expect, test } from 'bun:test';
import type { SessionEvent } from '@harnesys/studio-shared';
import { normalizeThreadEvents } from './normalize-events';
import { reconcileSnapshot } from './reconcile-snapshot';

function delta(seq: number, text: string, id = 'slot-1'): SessionEvent {
  return { type: 'text-delta', runId: 'r1', seq, id, text };
}

function stats(seq: number, threadSeq: number): SessionEvent {
  return {
    type: 'model.stats',
    runId: 'r1',
    seq,
    threadSeq,
    tools: 0,
    deferredPending: 0,
    systemChars: 0,
    notesChars: 0,
    notesErrors: [],
  };
}

function userEvent(threadSeq: number, seq: number, clientEventId: string): SessionEvent {
  return { type: 'user', text: 'START', runId: 'r1', seq, threadSeq, clientEventId };
}

function liveDelta(text: string, id = 'slot-1'): SessionEvent {
  return { type: 'text-delta', text, id, runId: 'r1' };
}

function liveReasoning(text: string, id = 'reasoning-1'): SessionEvent {
  return { type: 'reasoning-delta', text, id, runId: 'r1' };
}

function reasoningUsage(reasoning: string, text = '', threadSeq = 2): SessionEvent {
  return {
    type: 'model.usage',
    usage: { model: 'm', promptTokens: 1, generatedTokens: 1 },
    ...(text === '' ? {} : { text }),
    reasoning,
    runId: 'r1',
    seq: threadSeq,
    threadSeq,
  };
}

function usage(text: string, threadSeq = 2): SessionEvent {
  return {
    type: 'model.usage',
    usage: { model: 'm', promptTokens: 1, generatedTokens: 1 },
    text,
    runId: 'r1',
    seq: threadSeq,
    threadSeq,
  };
}

describe('normalizeThreadEvents', () => {
  test('coalesces continuation deltas of one stream slot', () => {
    const normalized = normalizeThreadEvents([delta(1, 'A'), delta(2, 'B'), delta(3, 'C')]);
    expect(normalized).toHaveLength(1);
    const [event] = normalized;
    expect(event?.type === 'text-delta' && event.text).toBe('ABC');
  });

  test('keeps only the last model.stats event and its position', () => {
    const normalized = normalizeThreadEvents([
      stats(1, 1),
      userEvent(2, 2, 'ce-1'),
      stats(3, 3),
      delta(4, 'A'),
    ]);
    expect(normalized.map((event) => event.type)).toEqual(['user', 'model.stats', 'text-delta']);
    expect(normalized[1]?.threadSeq).toBe(3);
  });

  test('a log without model.stats keeps every other event', () => {
    const normalized = normalizeThreadEvents([userEvent(1, 1, 'ce-1'), delta(2, 'A')]);
    expect(normalized.map((event) => event.type)).toEqual(['user', 'text-delta']);
  });

  test('drops live deltas already covered by a model.usage block', () => {
    const normalized = normalizeThreadEvents([
      userEvent(1, 1, 'ce-1'),
      liveDelta('Hello'),
      liveDelta(' world'),
      usage('Hello world'),
    ]);
    expect(normalized.map((event) => event.type)).toEqual(['user', 'model.usage']);
  });

  test('drops live deltas that are only a prefix of a finalized block', () => {
    const normalized = normalizeThreadEvents([
      userEvent(1, 1, 'ce-1'),
      liveDelta('Hello'),
      usage('Hello world'),
    ]);
    expect(normalized.map((event) => event.type)).toEqual(['user', 'model.usage']);
  });

  test('keeps live deltas of a block that has no usage yet', () => {
    const normalized = normalizeThreadEvents([
      userEvent(1, 1, 'ce-1'),
      usage('First block'),
      liveDelta('Second'),
    ]);
    expect(normalized.map((event) => event.type)).toEqual(['user', 'model.usage', 'text-delta']);
  });

  test('drops live reasoning deltas already covered by a model.usage block', () => {
    const normalized = normalizeThreadEvents([
      userEvent(1, 1, 'ce-1'),
      liveReasoning('Thinking'),
      liveReasoning(' about it'),
      reasoningUsage('Thinking about it'),
    ]);
    expect(normalized.map((event) => event.type)).toEqual(['user', 'model.usage']);
  });

  test('keeps live reasoning of a block that has no usage yet', () => {
    const normalized = normalizeThreadEvents([
      userEvent(1, 1, 'ce-1'),
      reasoningUsage('First block'),
      liveReasoning('Second'),
    ]);
    expect(normalized.map((event) => event.type)).toEqual([
      'user',
      'model.usage',
      'reasoning-delta',
    ]);
  });

  test('reconciling a history page with live deltas does not duplicate text', () => {
    const merged = normalizeThreadEvents(
      reconcileSnapshot(
        [userEvent(1, 1, 'ce-1'), liveDelta('Hello'), liveDelta(' world')],
        [userEvent(1, 1, 'ce-1'), usage('Hello world')],
        { windowStart: 1 },
      ),
    );
    expect(merged.map((event) => event.type)).toEqual(['user', 'model.usage']);
  });

  test('reconciling a history page with live reasoning does not move the thought below the answer', () => {
    const merged = normalizeThreadEvents(
      reconcileSnapshot(
        [userEvent(1, 1, 'ce-1'), liveReasoning('Thinking'), liveDelta('Hello')],
        [userEvent(1, 1, 'ce-1'), reasoningUsage('Thinking', 'Hello')],
        { windowStart: 1 },
      ),
    );
    expect(merged.map((event) => event.type)).toEqual(['user', 'model.usage']);
  });
});
