import { describe, expect, test } from 'bun:test';
import type { Thread } from '@/entities/thread';
import {
  threadHeaderAvatarStatus,
  threadHeaderStatus,
  threadHeaderSubtitle,
} from './thread-header';

function thread(overrides: Partial<Thread> = {}): Thread {
  return {
    id: 'thread-1',
    agentId: 'agent-1',
    members: [],
    title: 'Thread',
    kind: 'chat',
    updatedAt: '2026-01-01T10:00:00.000Z',
    unread: false,
    workspaceRef: null,
    ...overrides,
  };
}

describe('threadHeaderStatus', () => {
  test('prioritizes waiting and parked states over running', () => {
    expect(threadHeaderStatus({ phase: 'live', waiting: true, hasError: false }).label).toBe(
      'Waiting',
    );
    expect(threadHeaderStatus({ phase: 'parked', waiting: false, hasError: true }).label).toBe(
      'Waiting',
    );
  });

  test('reports running, queued, error and idle states', () => {
    expect(threadHeaderStatus({ phase: 'live', waiting: false, hasError: false }).label).toBe(
      'Running',
    );
    expect(threadHeaderStatus({ phase: 'queued', waiting: false, hasError: false }).label).toBe(
      'Queued',
    );
    expect(threadHeaderStatus({ phase: 'idle', waiting: false, hasError: true }).label).toBe(
      'Error',
    );
    expect(threadHeaderStatus({ phase: 'idle', waiting: false, hasError: false }).label).toBe(
      'Idle',
    );
  });
});

describe('threadHeaderAvatarStatus', () => {
  test('maps waiting, running, queued, error and idle states to mascot moods', () => {
    expect(threadHeaderAvatarStatus({ phase: 'live', waiting: true, hasError: false })).toBe(
      'waiting',
    );
    expect(threadHeaderAvatarStatus({ phase: 'parked', waiting: false, hasError: true })).toBe(
      'waiting',
    );
    expect(threadHeaderAvatarStatus({ phase: 'live', waiting: false, hasError: false })).toBe(
      'running',
    );
    expect(threadHeaderAvatarStatus({ phase: 'queued', waiting: false, hasError: false })).toBe(
      'waiting',
    );
    expect(threadHeaderAvatarStatus({ phase: 'idle', waiting: false, hasError: true })).toBe(
      'error',
    );
    expect(threadHeaderAvatarStatus({ phase: 'idle', waiting: false, hasError: false })).toBe(
      'idle',
    );
  });
});

describe('threadHeaderSubtitle', () => {
  test('combines issue code, agent, entry count and update time', () => {
    const now = Date.parse('2026-01-01T10:05:00.000Z');
    expect(
      threadHeaderSubtitle({
        thread: thread({ kind: 'issue', issueId: '12345678-0000-0000-0000-000000000000' }),
        agentName: 'Builder',
        entries: 2,
        now,
      }),
    ).toBe('ISSUE-12345678 · Builder · 2 entries · Updated 5 minutes ago');
  });

  test('uses member count for group threads', () => {
    const now = Date.parse('2026-01-01T10:00:00.000Z');
    const member = {
      actor: {
        id: 'u1',
        kind: 'user' as const,
        displayName: 'Ana',
        handle: null,
        avatar: null,
        color: null,
        status: 'active' as const,
      },
      agentId: null,
      role: 'member' as const,
      joinedAt: '2026-01-01T10:00:00.000Z',
      mutedAt: null,
    };
    expect(
      threadHeaderSubtitle({
        thread: thread({ kind: 'group', members: [member] }),
        agentName: 'Builder',
        entries: 1,
        now,
      }),
    ).toBe('1 member · 1 entry · Updated just now');
  });
});
