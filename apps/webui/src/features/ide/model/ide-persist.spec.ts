import { describe, expect, test } from 'bun:test';
import type { PersistedIdeWorkspace } from '@harnesys/studio-shared';
import { isHomeWorkspace } from './ide-layout';
import { workspaceFromPersisted } from './ide-persist';

describe('home page workspace', () => {
  test('empty persisted workspace hydrates to a single home page tab', () => {
    const workspace = workspaceFromPersisted(null);
    expect(workspace.tabs).toHaveLength(1);
    expect(workspace.tabs[0]?.kind).toBe('page');
    expect(workspace.activeId).toBe(workspace.tabs[0]?.id);
    expect(isHomeWorkspace(workspace)).toBe(true);
  });
});

describe('feed attachment tabs persistence', () => {
  test('round-trips a feed attachment file tab target', () => {
    const id = 'file:org-1:feed-att:org-1:entry-1:att-1';
    const persisted: PersistedIdeWorkspace = {
      tabs: [
        {
          id,
          kind: 'file',
          projectId: 'org-1',
          path: 'notes.md',
          target: {
            source: 'feed-attachment',
            orgId: 'org-1',
            entryId: 'entry-1',
            attachmentId: 'att-1',
            name: 'notes.md',
            mediaType: 'text/markdown',
          },
        },
      ],
      activeId: id,
      activeGroupId: 'group-1',
      groups: [{ id: 'group-1', tabIds: [id], activeId: id }],
    };
    const workspace = workspaceFromPersisted(persisted);
    expect(workspace.tabs[0]?.target).toEqual({
      source: 'feed-attachment',
      orgId: 'org-1',
      entryId: 'entry-1',
      attachmentId: 'att-1',
      name: 'notes.md',
      mediaType: 'text/markdown',
    });
    expect(workspace.tabs[0]?.path).toBe('notes.md');
    expect(workspace.activeId).toBe(id);
  });
});
