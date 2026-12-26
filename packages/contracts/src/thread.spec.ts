import { describe, expect, test } from 'bun:test';
import {
  type CreateThreadBody,
  CreateThreadBodySchema,
  type CreateThreadKind,
  CreateThreadKindSchema,
  ThreadKindSchema,
  ThreadSummarySchema,
} from './thread.ts';
import { CreateDirectThreadBodySchema } from './thread-body.ts';

const THREAD_ID = '11111111-1111-4111-8111-111111111111';
const ORG_ID = '44444444-4444-4444-8444-444444444444';
const ACTOR_ID = '22222222-2222-4222-8222-222222222222';

function workflowSummary() {
  return {
    id: THREAD_ID,
    orgId: ORG_ID,
    title: 'Hidden workflow thread',
    agentId: null,
    members: [],
    autoReplyAgentId: null,
    policy: { version: 2 },
    participants: [],
    kind: 'workflow',
    origin: 'automation',
    visibility: 'org',
    issueId: null,
    parentThreadId: null,
    forkAt: null,
    createdAt: '2026-01-01T00:00:00Z',
    updatedAt: '2026-01-01T00:00:00Z',
    lastSeenAt: null,
    mutedAt: null,
    unread: false,
    pinned: false,
    archivedAt: null,
    runProfileId: null,
    workspaceRef: null,
    bindingLocked: false,
    activeRun: null,
    lastError: null,
    icon: null,
    color: null,
  };
}

describe('public thread creation contract', () => {
  test('CreateThreadKindSchema accepts public kinds and rejects workflow and unknown kinds', () => {
    for (const kind of ['direct', 'chat', 'group', 'issue'] as const) {
      expect(CreateThreadKindSchema.safeParse(kind).success).toBe(true);
    }
    expect(CreateThreadKindSchema.safeParse('workflow').success).toBe(false);
    expect(CreateThreadKindSchema.safeParse('subagent').success).toBe(false);
    expect(CreateThreadKindSchema.safeParse('dm').success).toBe(false);
    expect(CreateThreadKindSchema.safeParse('').success).toBe(false);
    expect(CreateThreadKindSchema.safeParse(undefined).success).toBe(false);
  });

  test('CreateThreadBodySchema accepts direct/chat/group/issue and rejects workflow and unknown', () => {
    for (const kind of ['direct', 'chat', 'group', 'issue']) {
      expect(CreateThreadBodySchema.safeParse({ kind }).success).toBe(true);
    }
    expect(CreateThreadBodySchema.safeParse({}).success).toBe(true);
    expect(CreateThreadBodySchema.safeParse({ kind: 'workflow' }).success).toBe(false);
    expect(CreateThreadBodySchema.safeParse({ kind: 'workflow', title: 'Hidden' }).success).toBe(
      false,
    );
    expect(CreateThreadBodySchema.safeParse({ kind: 'unknown' }).success).toBe(false);
    expect(CreateThreadBodySchema.safeParse({ kind: null }).success).toBe(false);
  });

  test('type contract excludes workflow from CreateThreadKind and CreateThreadBody', () => {
    const kind: CreateThreadKind = 'chat';
    const body: CreateThreadBody = { kind };
    expect(body.kind).toBe('chat');
    // @ts-expect-error hidden workflow threads cannot be requested publicly
    const hiddenKind: CreateThreadKind = 'workflow';
    // @ts-expect-error hidden workflow threads cannot be requested publicly
    const hiddenBody: CreateThreadBody = { kind: 'workflow' };
    expect(String(hiddenKind)).toBe('workflow');
    expect(String(hiddenBody.kind)).toBe('workflow');
  });

  test('ThreadKindSchema and ThreadSummarySchema still accept hidden workflow threads', () => {
    expect(ThreadKindSchema.safeParse('workflow').success).toBe(true);
    expect(ThreadKindSchema.safeParse('subagent').success).toBe(true);
    for (const kind of ['direct', 'chat', 'group', 'issue']) {
      expect(ThreadKindSchema.safeParse(kind).success).toBe(true);
    }
    const parsed = ThreadSummarySchema.parse(workflowSummary());
    expect(parsed.kind).toBe('workflow');
  });

  test('CreateDirectThreadBodySchema is unchanged', () => {
    expect(CreateDirectThreadBodySchema.parse({ actorId: ACTOR_ID }).actorId).toBe(ACTOR_ID);
    expect(
      CreateDirectThreadBodySchema.parse({ actorId: ACTOR_ID, title: 'Direct message' }).title,
    ).toBe('Direct message');
    expect(CreateDirectThreadBodySchema.safeParse({ title: 'Missing actor' }).success).toBe(false);
  });
});
