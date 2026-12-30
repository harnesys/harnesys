import { describe, expect, test } from 'bun:test';
import type { IdeTab } from './ide.store';
import {
  closeTabState,
  createHomeWorkspace,
  createWorkspaceWithTab,
  type IdeSplitNode,
  type IdeWorkspaceState,
  isHomeWorkspace,
  splitGroupState,
  upsertTabState,
} from './ide-layout';

const tab: IdeTab = { id: 'thread:p1:t1', kind: 'thread', projectId: 'p1', threadId: 't1' };

function split(ws: IdeWorkspaceState, side: 'left' | 'right' | 'up' | 'down') {
  const anchor = ws.groups[0];
  if (!anchor) {
    throw new Error('missing group');
  }
  const next = splitGroupState(ws, anchor.id, side, 'new-group');
  if (!next) {
    throw new Error('split failed');
  }
  const layout = next.layout;
  if (layout?.kind !== 'split') {
    throw new Error('expected split layout');
  }
  return { ws: next, layout, anchorId: anchor.id };
}

function groupId(node: IdeSplitNode): string {
  if (node.kind !== 'group') {
    throw new Error('expected group node');
  }
  return node.groupId;
}

describe('split group orientation', () => {
  test('right split is a row with the new group second', () => {
    const { layout, anchorId } = split(createWorkspaceWithTab(tab), 'right');
    expect(layout.orientation).toBe('row');
    expect(groupId(layout.first)).toBe(anchorId);
    expect(groupId(layout.second)).toBe('new-group');
  });

  test('left split is a row with the new group first', () => {
    const { layout, anchorId } = split(createWorkspaceWithTab(tab), 'left');
    expect(layout.orientation).toBe('row');
    expect(groupId(layout.first)).toBe('new-group');
    expect(groupId(layout.second)).toBe(anchorId);
  });

  test('down split is a column with the new group second', () => {
    const { layout, ws } = split(createWorkspaceWithTab(tab), 'down');
    expect(layout.orientation).toBe('column');
    expect(groupId(layout.second)).toBe('new-group');
    expect(ws.activeGroupId).toBe('new-group');
  });

  test('up split is a column with the new group first', () => {
    const { layout, anchorId } = split(createWorkspaceWithTab(tab), 'up');
    expect(layout.orientation).toBe('column');
    expect(groupId(layout.first)).toBe('new-group');
    expect(groupId(layout.second)).toBe(anchorId);
  });
});

describe('upsert tab replacement', () => {
  const page: IdeTab = { id: 'page:p1:p', kind: 'page', projectId: 'p1' };
  const nextTab: IdeTab = { id: 'preview:p1:preview', kind: 'preview', projectId: 'p1' };

  test('replaces an active page tab in place', () => {
    const ws = createWorkspaceWithTab(page);
    const next = upsertTabState(ws, nextTab, page.id);
    expect(next?.tabs.map((item) => item.id)).toEqual([nextTab.id]);
    expect(next?.groups[0]?.tabIds).toEqual([nextTab.id]);
    expect(next?.activeId).toBe(nextTab.id);
    expect(next?.groups[0]?.activeId).toBe(nextTab.id);
  });

  test('closes the page tab and activates an already open target', () => {
    const ws = createWorkspaceWithTab(tab);
    const withPage = upsertTabState(ws, page);
    if (!withPage) {
      throw new Error('open page failed');
    }
    const next = upsertTabState(withPage, tab, page.id);
    expect(next?.tabs.map((item) => item.id)).toEqual([tab.id]);
    expect(next?.activeId).toBe(tab.id);
    expect(next?.groups).toHaveLength(1);
  });

  test('replaces the lone home page automatically when a tab opens', () => {
    const ws = createHomeWorkspace('p1');
    expect(isHomeWorkspace(ws)).toBe(true);
    const next = upsertTabState(ws, tab);
    expect(next?.tabs.map((item) => item.id)).toEqual([tab.id]);
    expect(next?.groups[0]?.tabIds).toEqual([tab.id]);
    expect(next?.activeId).toBe(tab.id);
    expect(isHomeWorkspace(next ?? ws)).toBe(false);
  });

  test('closing the last real tab leaves a home page tab', () => {
    const next = closeTabState(createWorkspaceWithTab(tab), tab.id);
    expect(next && isHomeWorkspace(next)).toBe(true);
    expect(next?.tabs[0]?.kind).toBe('page');
    expect(next?.activeId).toBe(next?.tabs[0]?.id);
  });

  test('closing the lone home page tab is a no-op', () => {
    const ws = createHomeWorkspace('p1');
    const pageId = ws.tabs[0]?.id ?? '';
    expect(closeTabState(ws, pageId)).toBeNull();
  });
});
