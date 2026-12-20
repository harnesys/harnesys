import { describe, expect, test } from 'bun:test';
import { completedChunk } from './ai-llm-complete.ts';
import { emptyStreamState, type StreamState } from './ai-llm-stream-parts.ts';

function stateOf(over: Partial<StreamState>): StreamState {
  return { ...emptyStreamState(), ...over };
}

describe('completedChunk finish reason', () => {
  test('a provider that reports tool-calls without any parsed call is downgraded to stop', async () => {
    const chunk = await completedChunk({}, stateOf({ finishReason: 'tool-calls' }));
    expect(chunk.finishReason).toBe('stop');
    expect(chunk.toolCalls).toBeUndefined();
  });

  test('parsed tool calls force the tool-calls finish reason', async () => {
    const chunk = await completedChunk(
      {},
      stateOf({
        finishReason: 'stop',
        toolCalls: [{ name: 'issue_list', args: {}, id: 'call-1' }],
      }),
    );
    expect(chunk.finishReason).toBe('tool-calls');
    expect(chunk.toolCalls).toHaveLength(1);
  });
});

describe('completedChunk structured output', () => {
  test('reads the AI SDK 7 output promise', async () => {
    const chunk = await completedChunk(
      { output: Promise.resolve({ ok: true }) },
      stateOf({}),
      'output',
    );
    expect(chunk.structured).toEqual({ ok: true });
  });

  test('uses the synthetic structured tool input fallback', async () => {
    const chunk = await completedChunk(
      {},
      stateOf({ structuredToolInput: { verdict: 'pass' } }),
      'tool',
    );
    expect(chunk.structured).toEqual({ verdict: 'pass' });
  });
});

describe('completedChunk without structured output', () => {
  test('does not treat the default text output as structured', async () => {
    const chunk = await completedChunk({ output: Promise.resolve('hello') }, stateOf({}));
    expect(chunk.structured).toBeUndefined();
  });
});
