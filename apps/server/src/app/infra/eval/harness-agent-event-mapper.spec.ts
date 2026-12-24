import { describe, expect, test } from 'bun:test';
import { AgentSessionEventMapper } from './harness-agent-event-mapper.ts';

describe('AgentSessionEventMapper', () => {
  test('maps injected memory context snapshots into persisted context events', () => {
    const events = new AgentSessionEventMapper().map({
      type: 'context',
      kind: 'memory_semantic',
      text: '<memory-semantic>\n- fact one\n</memory-semantic>',
      hash: 'abc123',
      supersedes: true,
    } as never);
    expect(events).toEqual([
      {
        type: 'context',
        kind: 'memory_semantic',
        text: '<memory-semantic>\n- fact one\n</memory-semantic>',
        hash: 'abc123',
        supersedes: true,
      },
    ]);
  });
});
