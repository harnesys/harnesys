import { describe, expect, test } from 'bun:test';
import { memoryThread } from './thread.fakes.ts';
import { toThreadSummary } from './thread.helpers.ts';

describe('toThreadSummary', () => {
  test('a thread with no agent member still assembles with agentId null', () => {
    const summary = toThreadSummary({
      thread: memoryThread({ id: 'thread-1', kind: 'group', visibility: 'org' }),
      members: [
        {
          actor: {
            id: 'actor-user',
            kind: 'user',
            displayName: 'Ada',
            handle: null,
            avatar: null,
            color: null,
            status: 'active',
          },
          agentId: null,
          role: 'owner',
          joinedAt: '2026-01-01T00:00:00.000Z',
          mutedAt: null,
        },
      ],
      participants: [],
      active: null,
      unread: false,
    });
    expect(summary.agentId).toBeNull();
    expect(summary.members).toHaveLength(1);
  });

  test('agentId uses the agent actor reference, not the actor row id', () => {
    const summary = toThreadSummary({
      thread: memoryThread({ id: 'thread-1', kind: 'chat', visibility: 'members' }),
      members: [
        {
          actor: {
            id: 'actor-agent',
            kind: 'agent',
            displayName: 'Coder',
            handle: null,
            avatar: null,
            color: null,
            status: 'active',
          },
          agentId: 'agent-1',
          role: 'member',
          joinedAt: '2026-01-01T00:00:00.000Z',
          mutedAt: null,
        },
      ],
      participants: [],
      active: null,
      unread: false,
    });
    expect(summary.agentId).toBe('agent-1');
  });
});
