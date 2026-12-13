import { describe, expect, test } from 'bun:test';
import type { SessionEvent } from '@harnesys/studio-shared';
import { normalizeThreadEvents } from '../normalize-events';
import { reconcileSnapshot } from '../reconcile-snapshot';
import { splitRuns } from './feed-run-fold';
import type { FeedRun, FeedSegment } from './feed-types';

function usage(text: string, purpose?: 'memory.consolidate'): SessionEvent {
  return {
    type: 'model.usage',
    usage: { model: 'm', promptTokens: 1, generatedTokens: 1 },
    text,
    ...(purpose === undefined ? {} : { purpose }),
    runId: 'run-1',
  } as SessionEvent;
}

function delta(text: string, id = 'slot-1'): SessionEvent {
  return { type: 'text-delta', text, id, runId: 'run-1' } as SessionEvent;
}

function reasoningUsage(reasoning: string, purpose?: 'memory.consolidate'): SessionEvent {
  return {
    type: 'model.usage',
    usage: { model: 'm', promptTokens: 1, generatedTokens: 1 },
    reasoning,
    ...(purpose === undefined ? {} : { purpose }),
    runId: 'run-1',
  } as SessionEvent;
}

function reasoningDelta(text: string, id = 'reasoning-1'): SessionEvent {
  return { type: 'reasoning-delta', text, id, runId: 'run-1' } as SessionEvent;
}

function reasoningTexts(run: FeedRun): string[] {
  const texts: string[] = [];
  for (const segment of run.segments) {
    if (segment.kind !== 'activity') {
      continue;
    }
    for (const item of segment.items) {
      if (item.type !== 'group') {
        continue;
      }
      for (const chunk of item.chunks) {
        if (chunk.type === 'reasoning') {
          texts.push(chunk.events.map((event) => event.text).join(''));
        }
      }
    }
  }
  return texts;
}

function textSegments(run: FeedRun): Extract<FeedSegment, { kind: 'text' }>[] {
  return run.segments.filter(
    (segment): segment is Extract<FeedSegment, { kind: 'text' }> => segment.kind === 'text',
  );
}

describe('assistant text from model.usage blocks', () => {
  test('renders history that only has the final usage block', () => {
    const [run] = splitRuns([usage('Hello world')]);
    const segments = textSegments(run as FeedRun);
    expect(segments).toHaveLength(1);
    expect(segments[0]?.text).toBe('Hello world');
    expect(segments[0]?.id).toBeUndefined();
  });

  test('does not duplicate text when live deltas already rendered the block', () => {
    const [run] = splitRuns([delta('Hello'), delta(' world'), usage('Hello world')]);
    const segments = textSegments(run as FeedRun);
    expect(segments).toHaveLength(1);
    expect(segments[0]?.text).toBe('Hello world');
    expect(segments[0]?.id).toBe('slot-1');
  });

  test('does not duplicate text when live deltas carry no slot id', () => {
    const [run] = splitRuns([delta('Hello', ''), delta(' world', ''), usage('Hello world')]);
    const segments = textSegments(run as FeedRun);
    expect(segments).toHaveLength(1);
    expect(segments[0]?.text).toBe('Hello world');
  });

  test('does not duplicate text when activity arrived after the live text', () => {
    const [run] = splitRuns([
      delta('Hello world'),
      { type: 'reasoning-end', id: 'r-1', runId: 'run-1' } as SessionEvent,
      usage('Hello world'),
    ]);
    const segments = textSegments(run as FeedRun);
    expect(segments).toHaveLength(1);
    expect(segments[0]?.text).toBe('Hello world');
  });

  test('ignores a repeated usage block', () => {
    const [run] = splitRuns([usage('Hello world'), usage('Hello world')]);
    expect(textSegments(run as FeedRun)).toHaveLength(1);
  });

  test('ignores memory-purpose usage blocks', () => {
    const [run] = splitRuns([usage('consolidation note', 'memory.consolidate')]);
    expect(textSegments(run as FeedRun)).toHaveLength(0);
  });
});

describe('assistant reasoning from model.usage blocks', () => {
  test('renders history reasoning before the assistant text', () => {
    const [run] = splitRuns([
      {
        type: 'model.usage',
        usage: { model: 'm', promptTokens: 1, generatedTokens: 1 },
        text: 'Hello',
        reasoning: 'Thinking about it',
        runId: 'run-1',
      } as SessionEvent,
    ]);
    expect(reasoningTexts(run as FeedRun)).toEqual(['Thinking about it']);
    expect(textSegments(run as FeedRun).map((segment) => segment.text)).toEqual(['Hello']);
    expect((run as FeedRun).segments.map((segment) => segment.kind)).toEqual(['activity', 'text']);
  });

  test('does not duplicate reasoning already rendered from live deltas', () => {
    const [run] = splitRuns([
      reasoningDelta('Thinking '),
      reasoningDelta('about it'),
      reasoningUsage('Thinking about it'),
    ]);
    expect(reasoningTexts(run as FeedRun)).toEqual(['Thinking about it']);
  });

  test('completes a partially streamed reasoning block', () => {
    const [run] = splitRuns([reasoningDelta('Thinking'), reasoningUsage('Thinking about it')]);
    expect(reasoningTexts(run as FeedRun)).toEqual(['Thinking about it']);
  });

  test('ignores a repeated usage block with reasoning', () => {
    const [run] = splitRuns([
      reasoningUsage('Thinking about it'),
      reasoningUsage('Thinking about it'),
    ]);
    expect(reasoningTexts(run as FeedRun)).toEqual(['Thinking about it']);
  });

  test('ignores memory-purpose reasoning', () => {
    const [run] = splitRuns([reasoningUsage('internal note', 'memory.consolidate')]);
    expect(reasoningTexts(run as FeedRun)).toHaveLength(0);
  });
});

describe('reconciled history', () => {
  test('keeps the reasoning block above the answer', () => {
    const user = {
      type: 'user',
      text: 'hi',
      runId: 'run-1',
      seq: 1,
      threadSeq: 1,
      clientEventId: 'ce-1',
    } as SessionEvent;
    const usage = {
      type: 'model.usage',
      usage: { model: 'm', promptTokens: 1, generatedTokens: 1 },
      text: 'Hello',
      reasoning: 'Thinking about it',
      runId: 'run-1',
      seq: 2,
      threadSeq: 2,
    } as SessionEvent;
    const events = normalizeThreadEvents(
      reconcileSnapshot(
        [user, reasoningDelta('Thinking about it'), delta('Hello')],
        [user, usage],
        { windowStart: 1 },
      ),
    );
    const [run] = splitRuns(events);
    expect((run as FeedRun).segments.map((segment) => segment.kind)).toEqual([
      'user',
      'activity',
      'text',
    ]);
    expect(reasoningTexts(run as FeedRun)).toEqual(['Thinking about it']);
  });
});
