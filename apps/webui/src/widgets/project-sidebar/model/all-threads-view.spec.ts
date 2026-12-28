import { describe, expect, test } from 'bun:test';
import type { Thread } from '@/entities/thread';
import {
  ALL_THREAD_KINDS,
  allKindOf,
  allThreadsView,
  DEFAULT_DISPLAY_MODES,
} from './all-threads-view';
import { combineSectionThreads } from './combine-section-threads';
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

function viewInput(
  threads: readonly Thread[],
  overrides: Partial<Parameters<typeof allThreadsView>[0]> = {},
): Parameters<typeof allThreadsView>[0] {
  return {
    threads,
    viewerActorId: null,
    departmentsOf: () => [],
    unitScopes: ['org'],
    views: ['all'],
    query: '',
    kindOrder: ALL_THREAD_KINDS,
    hiddenKinds: [],
    archivedView: false,
    isActive: () => false,
    displayModes: { ...DEFAULT_DISPLAY_MODES },
    flatSort: 'time',
    agentNameOf: () => null,
    issueThreadVisible: () => true,
    ...overrides,
  };
}

describe('workflow threads in sidebar views', () => {
  test('allKindOf maps workflow threads to the workflows kind', () => {
    expect(allKindOf(thread())).toBe('workflows');
  });

  test('allThreadsView hides workflow threads while the workflows section is disabled', () => {
    const view = allThreadsView(
      viewInput([thread(), thread({ id: 'chat-1', kind: 'chat', title: 'Visible chat' })], {
        hiddenKinds: ['workflows'],
      }),
    );
    expect(view.total).toBe(1);
    expect(view.kindGroups.flatMap((group) => group.threads).map((item) => item.id)).toEqual([
      'chat-1',
    ]);
    expect(view.archivedTotal).toBe(0);
  });

  test('allThreadsView shows workflow threads in a flat workflows kind group when enabled', () => {
    const view = allThreadsView(
      viewInput([thread(), thread({ id: 'chat-1', kind: 'chat', title: 'Visible chat' })]),
    );
    expect(view.total).toBe(2);
    const workflows = view.kindGroups.find((group) => group.kind === 'workflows');
    expect(workflows?.threads.map((item) => item.id)).toEqual(['thread-1']);
    expect(workflows?.agentGroups).toEqual([]);
    expect(workflows?.issueGroups).toEqual([]);
    expect(workflows?.evalGroups).toEqual([]);
    expect(view.archivedTotal).toBe(0);
  });

  test('allThreadsView folds workflow threads by agent in agent display mode', () => {
    const view = allThreadsView(
      viewInput([thread({ agentId: 'agent-1' }), thread({ id: 'thread-2', agentId: 'agent-1' })], {
        displayModes: { ...DEFAULT_DISPLAY_MODES, workflows: 'agent' },
      }),
    );
    const workflows = view.kindGroups.find((group) => group.kind === 'workflows');
    expect(workflows?.agentGroups).toEqual([
      {
        agentId: 'agent-1',
        threads: expect.arrayContaining([
          expect.objectContaining({ id: 'thread-1' }),
          expect.objectContaining({ id: 'thread-2' }),
        ]),
      },
    ]);
  });

  test('allThreadsView in archived mode shows only archived threads', () => {
    const active = thread({ id: 'chat-1', kind: 'chat', title: 'Visible chat' });
    const archived = thread({
      id: 'chat-2',
      kind: 'chat',
      title: 'Archived chat',
      archivedAt: '2026-01-02T00:00:00.000Z',
    });
    const view = allThreadsView(
      viewInput([active, archived], { archivedView: true, hiddenKinds: [] }),
    );
    expect(view.total).toBe(0);
    expect(view.kindGroups).toEqual([]);
    expect(view.archivedTotal).toBe(1);
    expect(
      view.archivedKindGroups.flatMap((group) => group.threads).map((item) => item.id),
    ).toEqual(['chat-2']);
  });

  test('allThreadsView in list mode excludes archived threads', () => {
    const active = thread({ id: 'chat-1', kind: 'chat', title: 'Visible chat' });
    const archived = thread({
      id: 'chat-2',
      kind: 'chat',
      title: 'Archived chat',
      archivedAt: '2026-01-02T00:00:00.000Z',
    });
    const view = allThreadsView(viewInput([active, archived], { hiddenKinds: [] }));
    expect(view.total).toBe(1);
    expect(view.archivedTotal).toBe(0);
    expect(view.archivedKindGroups).toEqual([]);
  });

  test('combineSectionThreads only appends workflow threads and dedupes ids', () => {
    const stored = thread({ id: 'chat-1', kind: 'chat', title: 'Visible chat' });
    const workflow = thread({ id: 'workflow-1' });
    const duplicate = thread({ id: 'chat-1', kind: 'chat', title: 'Visible chat' });
    const result = combineSectionThreads({
      stored: [stored],
      archived: [duplicate],
      workflows: [duplicate, workflow],
      archivedView: false,
    });
    expect(result.map((item) => item.id)).toEqual(['chat-1', 'workflow-1']);
  });

  test('combineSectionThreads in archived mode ignores active stored threads', () => {
    const stored = thread({ id: 'chat-1', kind: 'chat', title: 'Visible chat' });
    const archived = thread({
      id: 'chat-2',
      kind: 'chat',
      title: 'Archived chat',
      archivedAt: '2026-01-02T00:00:00.000Z',
    });
    const workflow = thread({ id: 'workflow-1' });
    const result = combineSectionThreads({
      stored: [stored],
      archived: [archived],
      workflows: [workflow],
      archivedView: true,
    });
    expect(result.map((item) => item.id)).toEqual(['chat-2', 'workflow-1']);
  });

  test('combineSectionThreads ignores non-workflow rows from the workflow query', () => {
    const stored = thread({ id: 'chat-1', kind: 'chat', title: 'Visible chat' });
    const duplicate = thread({ id: 'chat-1', kind: 'chat', title: 'Visible chat' });
    const result = combineSectionThreads({
      stored: [stored],
      workflows: [duplicate],
      archivedView: false,
    });
    expect(result.map((item) => item.id)).toEqual(['chat-1']);
  });

  test('buildThreadTree drops workflow threads', () => {
    const tree = buildThreadTree([
      thread(),
      thread({ id: 'chat-2', kind: 'chat', title: 'Visible chat' }),
    ]);
    expect(tree.map((node) => node.thread.id)).toEqual(['chat-2']);
  });

  test('allThreadsView sorts by active, pinned, and ISO-8601 updatedAt descending', () => {
    const items = [
      thread({ id: 'old', kind: 'chat', updatedAt: '2026-01-01T00:00:00.000Z' }),
      thread({ id: 'pinned', kind: 'chat', pinned: true, updatedAt: '2026-01-02T00:00:00.000Z' }),
      thread({ id: 'newest', kind: 'chat', updatedAt: '2026-01-05T00:00:00.000Z' }),
      thread({ id: 'active-old', kind: 'chat', updatedAt: '2026-01-01T00:00:01.000Z' }),
    ];
    const folded = allThreadsView(
      viewInput(items, {
        isActive: (item) => item.id === 'active-old',
      }),
    );
    expect(folded.kindGroups[0]?.threads.map((item) => item.id)).toEqual([
      'active-old',
      'pinned',
      'newest',
      'old',
    ]);

    const flat = allThreadsView(
      viewInput(items, {
        displayModes: { ...DEFAULT_DISPLAY_MODES, agents: 'flat' },
        flatSort: 'time',
      }),
    );
    expect(flat.kindGroups[0]?.threads.map((item) => item.id)).toEqual([
      'newest',
      'pinned',
      'active-old',
      'old',
    ]);
  });
});
