import { describe, expect, test } from 'bun:test';
import { dmKeyOf, isThreadUnreadForActor } from './thread.ts';
import {
  canArchiveThread,
  canManageThreadMembers,
  canReadThread,
  canWriteThread,
  hasActiveOwner,
  type ThreadAccessFacts,
} from './thread-access.ts';

function facts(overrides: Partial<ThreadAccessFacts> = {}): ThreadAccessFacts {
  return {
    kind: 'chat',
    visibility: 'members',
    actorId: 'actor-a',
    capabilities: ['desk.read'],
    memberRoles: new Map([['actor-a', 'member']]),
    memberActorIds: new Set(['actor-a']),
    hasActiveOwner: true,
    linkedExternalRead: false,
    ...overrides,
  };
}

describe('thread access policy', () => {
  test('legacy org threads stay readable for every desk.read holder', () => {
    expect(canReadThread(facts({ visibility: 'org' }))).toBe(true);
    expect(
      canReadThread(
        facts({
          visibility: 'org',
          memberRoles: new Map(),
          memberActorIds: new Set(),
        }),
      ),
    ).toBe(true);
  });

  test('a members thread is visible to its members only', () => {
    expect(canReadThread(facts())).toBe(true);
    expect(
      canReadThread(
        facts({
          actorId: 'actor-b',
          memberRoles: new Map([['actor-a', 'owner']]),
          memberActorIds: new Set(['actor-a']),
        }),
      ),
    ).toBe(false);
  });

  test('an orphan members thread is readable for member.manage repair', () => {
    const orphan = facts({
      actorId: 'actor-admin',
      capabilities: ['desk.read', 'member.manage'],
      memberRoles: new Map(),
      memberActorIds: new Set(),
      hasActiveOwner: false,
    });
    expect(canReadThread(orphan)).toBe(true);
    expect(canReadThread({ ...orphan, capabilities: ['desk.read'] })).toBe(false);
  });

  test('direct threads never fall back to member.manage', () => {
    expect(
      canReadThread(
        facts({
          kind: 'direct',
          actorId: 'actor-admin',
          capabilities: ['desk.read', 'member.manage'],
          memberRoles: new Map(),
          memberActorIds: new Set(),
          hasActiveOwner: false,
        }),
      ),
    ).toBe(false);
  });

  test('issue threads read as org even when a stale row says members', () => {
    expect(
      canReadThread(
        facts({
          kind: 'issue',
          visibility: 'members',
          memberRoles: new Map(),
          memberActorIds: new Set(),
        }),
      ),
    ).toBe(true);
  });

  test('writing needs access and desk.write; owning needs owner or member.manage', () => {
    expect(canWriteThread(facts({ capabilities: ['desk.read'] }))).toBe(false);
    expect(canWriteThread(facts({ capabilities: ['desk.read', 'desk.write'] }))).toBe(true);
    expect(
      canManageThreadMembers(
        facts({
          memberRoles: new Map([['actor-a', 'owner']]),
          capabilities: ['desk.read'],
        }),
      ),
    ).toBe(true);
    expect(
      canManageThreadMembers(
        facts({
          memberRoles: new Map([['actor-a', 'member']]),
          capabilities: ['desk.read'],
        }),
      ),
    ).toBe(false);
    expect(
      canManageThreadMembers(
        facts({
          memberRoles: new Map([['actor-a', 'member']]),
          capabilities: ['desk.read', 'member.manage'],
        }),
      ),
    ).toBe(true);
  });

  test('active owner detection ignores departed members', () => {
    expect(
      hasActiveOwner(
        new Map([
          ['owner', 'owner'],
          ['member', 'member'],
        ]),
        new Set(['member']),
      ),
    ).toBe(false);
    expect(hasActiveOwner(new Map([['owner', 'owner']]), new Set(['owner']))).toBe(true);
  });
});

describe('thread unread state', () => {
  const base = {
    threadUpdatedAt: '2026-01-02T00:00:00.000Z',
    threadCreatedAt: '2026-01-01T00:00:00.000Z',
    actorCreatedAt: '2026-01-01T00:00:00.000Z',
    lastSeenAt: null,
    mutedAt: null,
  };

  test('unread for an actor until that actor reads it', () => {
    expect(isThreadUnreadForActor(base)).toBe(true);
    expect(isThreadUnreadForActor({ ...base, lastSeenAt: '2026-01-03T00:00:00.000Z' })).toBe(false);
    expect(isThreadUnreadForActor({ ...base, lastSeenAt: '2026-01-01T12:00:00.000Z' })).toBe(true);
  });

  test('a new actor joining an old thread does not inherit its unread past', () => {
    expect(
      isThreadUnreadForActor({
        ...base,
        threadUpdatedAt: '2026-01-01T12:00:00.000Z',
        actorCreatedAt: '2026-01-01T18:00:00.000Z',
      }),
    ).toBe(false);
  });

  test('a non-member can mute an org thread and unread is suppressed for that actor only', () => {
    const factsWithoutMembership = facts({
      visibility: 'org',
      memberRoles: new Map(),
      memberActorIds: new Set(),
    });
    const reader = { ...factsWithoutMembership, actorId: 'actor-reader' };
    const other = { ...factsWithoutMembership, actorId: 'actor-other' };
    expect(canReadThread(reader)).toBe(true);
    expect(canReadThread(other)).toBe(true);

    const mutedForReader = isThreadUnreadForActor({
      ...base,
      mutedAt: '2026-01-01T00:00:00.000Z',
      lastSeenAt: '2026-01-01T00:00:00.000Z',
    });
    const unreadForOther = isThreadUnreadForActor({
      ...base,
      mutedAt: null,
      lastSeenAt: null,
    });
    expect(mutedForReader).toBe(false);
    expect(unreadForOther).toBe(true);
  });

  test('muted threads suppress unread', () => {
    expect(isThreadUnreadForActor({ ...base, mutedAt: '2026-01-01T00:00:00.000Z' })).toBe(false);
  });

  test('direct keys are stable regardless of member order', () => {
    expect(dmKeyOf(['actor-b', 'actor-a'])).toBe('actor-a:actor-b');
    expect(dmKeyOf(['actor-a', 'actor-b'])).toBe('actor-a:actor-b');
  });
});

describe('hidden workflow threads', () => {
  test('are readable with desk.read but never writable or manageable', () => {
    const workflow = facts({
      kind: 'workflow',
      visibility: 'members',
      actorId: 'actor-a',
      capabilities: ['desk.read', 'desk.write', 'member.manage'],
      memberRoles: new Map([['actor-a', 'owner']]),
      memberActorIds: new Set(['actor-a']),
    });
    expect(canReadThread(workflow)).toBe(true);
    expect(canWriteThread(workflow)).toBe(false);
    expect(canManageThreadMembers(workflow)).toBe(false);
    expect(canReadThread({ ...workflow, capabilities: ['desk.write'] })).toBe(false);
    expect(canReadThread({ ...workflow, actorId: null })).toBe(false);
  });

  test('can be archived with desk.write but not without it', () => {
    const workflow = facts({
      kind: 'workflow',
      capabilities: ['desk.read', 'desk.write'],
    });
    expect(canArchiveThread(workflow)).toBe(true);
    expect(canArchiveThread({ ...workflow, capabilities: ['desk.read'] })).toBe(false);
    expect(canArchiveThread({ ...workflow, capabilities: ['desk.write'] })).toBe(false);
  });
});
