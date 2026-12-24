import { describe, expect, test } from 'bun:test';
import type { SessionEvent } from 'harnesys';
import { compactEvents } from './consolidate-thread-model.helpers.ts';

function toolOutputEvent(output: unknown): SessionEvent {
  return {
    type: 'tool',
    phase: 'completed',
    toolCallId: 'call-1',
    name: 'threads_history',
    output,
  };
}

describe('compactEvents tool output metadata', () => {
  test('strips author and displayName recursively from JSON outputs', () => {
    const compact = compactEvents([
      toolOutputEvent(
        JSON.stringify({
          messages: [
            { text: 'hello', author: 'Mike', displayName: 'Mike' },
            { nested: { author: 'Mike', body: 'kept' } },
          ],
        }),
      ),
    ]);
    const output = String(compact[0]?.output ?? '');
    expect(output).toContain('hello');
    expect(output).toContain('body');
    expect(output).not.toContain('author');
    expect(output).not.toContain('displayName');
    expect(output).not.toContain('Mike');
  });

  test('keeps non-JSON outputs as-is', () => {
    const compact = compactEvents([toolOutputEvent('plain output with author text')]);
    expect(compact[0]?.output).toBe('plain output with author text');
  });
});
