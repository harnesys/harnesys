import { describe, expect, test } from 'bun:test';
import type { Thread } from '@/entities/thread';
import { allThreadsView } from './all-threads-view';
import { buildThreadTree } from './thread-tree';

function thread(overrides: Partial<Thread> = {}): Thread {
  return {
    id: 'thread-1',
    title: 'Workflow step',
    kind: 'workflow',
    agentId: null,
    members: [],
    updatedAt: '2026-01-01T00:00:00.000Z',
    unread: false,
    workspaceRef: null,
    ...overrides,
  };
}

describe('hidden workflow threads in sidebar views', () => {
  test('allThreadsView excludes workflow threads from every kind group', () => {
    const view = allThreadsView({
      threads: [thread(), thread({ id: 'chat-1', kind: 'chat', title: 'Visible chat' })],
      viewerActorId: null,
      departmentsOf: () => [],
      unitScopes: ['org'],
      views: ['all'],
      query: '',
      kindOrder: ['agents', 'evals', 'groups', 'issues', 'people', 'runs'],
      hiddenKinds: [],
      showArchived: true,
      isActive: () => false,
      displayModes: { agents: 'flat', evals: 'flat', issues: 'flat', runs: 'flat' },
      flatSort: 'time',
      agentNameOf: () => null,
      issueThreadVisible: () => true,
    });
    expect(view.total).toBe(1);
    expect(view.kindGroups.flatMap((group) => group.threads).map((item) => item.id)).toEqual([
      'chat-1',
    ]);
    expect(view.archivedTotal).toBe(0);
  });

  test('buildThreadTree drops workflow threads', () => {
    const tree = buildThreadTree([
      thread(),
      thread({ id: 'chat-2', kind: 'chat', title: 'Visible chat' }),
    ]);
    expect(tree.map((node) => node.thread.id)).toEqual(['chat-2']);
  });
});
