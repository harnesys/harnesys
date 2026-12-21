import { describe, expect, test } from 'bun:test';
import type { SessionEvent } from '../ports/session.ts';
import { rebuildThreadMessages } from './replay-thread-history.ts';

describe('replay thread history context events', () => {
  test('rebuilds hidden context messages in order after the user message', () => {
    const events: SessionEvent[] = [
      { type: 'user', text: 'hello', runId: 'run-1', seq: 1 },
      {
        type: 'context',
        kind: 'mode_directive',
        text: '<mode id="plan" name="Plan"><instructions>Do it</instructions></mode>',
        hash: 'h1',
        runId: 'run-1',
        seq: 2,
      },
      {
        type: 'context',
        kind: 'mode_directive',
        text: 'new',
        hash: 'h2',
        supersedes: true,
        runId: 'run-2',
        seq: 1,
      },
    ];
    const messages = rebuildThreadMessages(events) as Array<Record<string, unknown>>;
    expect(messages).toHaveLength(3);
    expect(messages[1]).toMatchObject({
      role: 'user',
      kind: 'context',
      contextKind: 'mode_directive',
      contextHash: 'h1',
    });
    expect(messages[2]).toMatchObject({
      role: 'user',
      kind: 'context',
      contextKind: 'mode_directive',
      contextHash: 'h2',
      contextSupersedes: true,
    });
  });
});
