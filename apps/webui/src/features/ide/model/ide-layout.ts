import { randomUUID } from '@/shared/lib/random-uuid';
import type { IdeTab } from './ide.store';
import {
  collapseLayout,
  type IdeSplitNode,
  type IdeSplitOrientation,
  type IdeSplitSide,
  replaceGroup,
} from './ide-tree';

export type { IdeSplitNode, IdeSplitOrientation, IdeSplitSide } from './ide-tree';
export { collapseLayout, replaceGroup, setSplitRatioState } from './ide-tree';
export interface IdeGroup {
  id: string;
  tabIds: string[];
  activeId: string | null;
}
export interface IdeWorkspaceState {
  tabs: IdeTab[];
  activeId: string | null;
  activeGroupId: string | null;
  groups: IdeGroup[];
  layout: IdeSplitNode | null;
}
export function createEmptyWorkspace(): IdeWorkspaceState {
  return { tabs: [], activeId: null, activeGroupId: null, groups: [], layout: null };
}
export function createHomeTab(projectId = ''): IdeTab {
  return {
    id: `page:${projectId}:${randomUUID()}`,
    kind: 'page',
    projectId,
  };
}
export function createHomeWorkspace(projectId = ''): IdeWorkspaceState {
  return createWorkspaceWithTab(createHomeTab(projectId));
}
export function isHomeWorkspace(ws: IdeWorkspaceState): boolean {
  return ws.tabs.length === 1 && ws.tabs[0]?.kind === 'page';
}
export function createWorkspaceWithTab(tab: IdeTab): IdeWorkspaceState {
  const groupId = randomUUID();
  return {
    tabs: [tab],
    activeId: tab.id,
    activeGroupId: groupId,
    groups: [{ id: groupId, tabIds: [tab.id], activeId: tab.id }],
    layout: { kind: 'group', groupId },
  };
}
export function findGroup(ws: IdeWorkspaceState, groupId: string): IdeGroup | null {
  return ws.groups.find((g) => g.id === groupId) ?? null;
}
export function groupOfTab(ws: IdeWorkspaceState, tabId: string): IdeGroup | null {
  return ws.groups.find((g) => g.tabIds.includes(tabId)) ?? null;
}
function replacePageTabState(
  ws: IdeWorkspaceState,
  pageTabId: string,
  tab: IdeTab,
): IdeWorkspaceState | null {
  const pageTab = ws.tabs.find((t) => t.id === pageTabId && t.kind === 'page');
  if (!pageTab) {
    return null;
  }
  if (ws.tabs.some((t) => t.id === tab.id)) {
    const closed = closeTabState(ws, pageTabId) ?? ws;
    return withActiveTabState(closed, tab.id) ?? closed;
  }
  return {
    ...ws,
    tabs: ws.tabs.map((t) => (t.id === pageTabId ? tab : t)),
    groups: ws.groups.map((group) => ({
      ...group,
      tabIds: group.tabIds.map((id) => (id === pageTabId ? tab.id : id)),
      activeId: group.activeId === pageTabId ? tab.id : group.activeId,
    })),
    activeId: ws.activeId === pageTabId ? tab.id : ws.activeId,
  };
}
function replacementTabId(
  ws: IdeWorkspaceState,
  tab: IdeTab,
  replaceTabId: string | undefined,
): string | undefined {
  if (replaceTabId && replaceTabId !== tab.id) {
    return replaceTabId;
  }
  if (isHomeWorkspace(ws) && ws.tabs[0]?.id !== tab.id) {
    return ws.tabs[0]?.id;
  }
  return undefined;
}
export function upsertTabState(
  ws: IdeWorkspaceState,
  tab: IdeTab,
  replaceTabId?: string,
): IdeWorkspaceState | null {
  const effectiveReplaceId = replacementTabId(ws, tab, replaceTabId);
  if (effectiveReplaceId) {
    const replaced = replacePageTabState(ws, effectiveReplaceId, tab);
    if (replaced) {
      return replaced;
    }
  }
  const existing = ws.tabs.find((t) => t.id === tab.id);
  if (existing) {
    const agentChanged =
      tab.kind === 'thread' && existing.kind === 'thread' && existing.agentId !== tab.agentId;
    const workflowChanged =
      tab.kind === 'workflow' &&
      existing.kind === 'workflow' &&
      (existing.workflowId !== tab.workflowId || existing.workflowRunId !== tab.workflowRunId);
    let patched = ws;
    if (agentChanged) {
      patched = {
        ...ws,
        tabs: ws.tabs.map((t) => (t.id === tab.id ? { ...t, agentId: tab.agentId } : t)),
      };
    } else if (workflowChanged && tab.kind === 'workflow') {
      patched = {
        ...ws,
        tabs: ws.tabs.map((t) =>
          t.id === tab.id
            ? {
                ...t,
                workflowId: tab.workflowId,
                ...(tab.workflowRunId === undefined
                  ? { workflowRunId: undefined }
                  : { workflowRunId: tab.workflowRunId }),
              }
            : t,
        ),
      };
    }
    const activated = withActiveTabState(patched, tab.id);
    if (activated) {
      return activated;
    }
    return agentChanged || workflowChanged ? patched : null;
  }
  const target = findGroup(ws, ws.activeGroupId ?? '') ?? ws.groups[0];
  if (!target) {
    return createWorkspaceWithTab(tab);
  }
  return {
    ...ws,
    tabs: [...ws.tabs, tab],
    activeId: tab.id,
    activeGroupId: target.id,
    groups: ws.groups.map((g) =>
      g.id === target.id ? { ...g, tabIds: [...g.tabIds, tab.id], activeId: tab.id } : g,
    ),
  };
}
export function withActiveTabState(ws: IdeWorkspaceState, tabId: string): IdeWorkspaceState | null {
  const group = groupOfTab(ws, tabId);
  if (!group) {
    return null;
  }
  if (ws.activeId === tabId && ws.activeGroupId === group.id) {
    return null;
  }
  return {
    ...ws,
    activeId: tabId,
    activeGroupId: group.id,
    groups: ws.groups.map((g) => (g.id === group.id ? { ...g, activeId: tabId } : g)),
  };
}
export function closeTabState(ws: IdeWorkspaceState, tabId: string): IdeWorkspaceState | null {
  const group = groupOfTab(ws, tabId);
  if (!group) {
    return null;
  }
  if (isHomeWorkspace(ws)) {
    return null;
  }
  const tabs = ws.tabs.filter((t) => t.id !== tabId);
  const tabIds = group.tabIds.filter((id) => id !== tabId);
  let groups = ws.groups;
  let layout = ws.layout;
  let activeGroupId = ws.activeGroupId;
  if (tabIds.length === 0) {
    groups = groups.filter((g) => g.id !== group.id);
    layout = collapseLayout(layout, group.id);
    if (activeGroupId === group.id) {
      activeGroupId = groups[0]?.id ?? null;
    }
  } else {
    const idx = group.tabIds.indexOf(tabId);
    const nextActive = tabIds[Math.min(idx, tabIds.length - 1)] ?? null;
    groups = groups.map((g) => (g.id === group.id ? { ...g, tabIds, activeId: nextActive } : g));
  }
  if (groups.length === 0) {
    return createHomeWorkspace();
  }
  const activeId =
    ws.activeId === tabId
      ? (groups.find((g) => g.id === activeGroupId)?.activeId ?? null)
      : ws.activeId;
  return { tabs, activeId, activeGroupId, groups, layout };
}
export function moveTabState(
  ws: IdeWorkspaceState,
  tabId: string,
  toGroupId: string,
  anchorTabId: string | null,
  after = false,
): IdeWorkspaceState | null {
  const from = groupOfTab(ws, tabId);
  const to = findGroup(ws, toGroupId);
  if (!from || !to) {
    return null;
  }
  if (from.id === to.id) {
    return reorderInGroup(ws, from, tabId, anchorTabId, after);
  }
  const fromTabIds = from.tabIds.filter((id) => id !== tabId);
  let groups = ws.groups.map((g) => {
    if (g.id === from.id) {
      return { ...g, tabIds: fromTabIds, activeId: g.activeId === tabId ? null : g.activeId };
    }
    return g;
  });
  let layout = ws.layout;
  let activeGroupId = ws.activeGroupId;
  if (fromTabIds.length === 0) {
    groups = groups.filter((g) => g.id !== from.id);
    layout = collapseLayout(layout, from.id);
    if (activeGroupId === from.id) {
      activeGroupId = null;
    }
  }
  const target = groups.find((g) => g.id === to.id) ?? to;
  const anchorIdx = anchorTabId ? target.tabIds.indexOf(anchorTabId) : -1;
  const insertAt = anchorIdx === -1 ? target.tabIds.length : anchorIdx + (after ? 1 : 0);
  const tabIds = [...target.tabIds];
  tabIds.splice(insertAt, 0, tabId);
  groups = groups.map((g) => (g.id === to.id ? { ...g, tabIds, activeId: tabId } : g));
  if (groups.length === 0) {
    return createEmptyWorkspace();
  }
  if (!activeGroupId) {
    activeGroupId = groups[0]?.id ?? null;
  }
  return {
    tabs: ws.tabs,
    activeId: tabId,
    activeGroupId: to.id,
    groups,
    layout,
  };
}
function reorderInGroup(
  ws: IdeWorkspaceState,
  group: IdeGroup,
  tabId: string,
  anchorTabId: string | null,
  after: boolean,
): IdeWorkspaceState | null {
  const tabIds = group.tabIds.filter((id) => id !== tabId);
  const anchorIdx = anchorTabId ? tabIds.indexOf(anchorTabId) : -1;
  if (anchorTabId && anchorIdx === -1) {
    return null;
  }
  tabIds.splice(anchorIdx === -1 ? tabIds.length : anchorIdx + (after ? 1 : 0), 0, tabId);
  if (tabIds.every((id, index) => id === group.tabIds[index])) {
    return null;
  }
  return {
    ...ws,
    groups: ws.groups.map((g) => (g.id === group.id ? { ...g, tabIds } : g)),
  };
}
export function splitGroupState(
  ws: IdeWorkspaceState,
  groupId: string,
  side: IdeSplitSide,
  newGroupId: string,
  tabId?: string,
): IdeWorkspaceState | null {
  const group = findGroup(ws, groupId);
  if (!group) {
    return null;
  }
  const movingId = tabId && group.tabIds.includes(tabId) ? tabId : group.activeId;
  const newGroup: IdeGroup = {
    id: newGroupId,
    tabIds: movingId ? [movingId] : [],
    activeId: movingId,
  };
  const rest: IdeGroup = {
    ...group,
    tabIds: group.tabIds.filter((id) => id !== movingId),
    activeId: group.tabIds.find((id) => id !== movingId) ?? null,
  };
  const groups = ws.groups.map((g) => (g.id === group.id ? rest : g)).concat(newGroup);
  const fresh: IdeSplitNode = { kind: 'group', groupId: newGroupId };
  const anchor: IdeSplitNode = { kind: 'group', groupId };
  const orientation: IdeSplitOrientation = side === 'up' || side === 'down' ? 'column' : 'row';
  const freshFirst = side === 'left' || side === 'up';
  const split: IdeSplitNode = {
    kind: 'split',
    splitId: randomUUID(),
    orientation,
    ratio: 0.5,
    first: freshFirst ? fresh : anchor,
    second: freshFirst ? anchor : fresh,
  };
  const layout = replaceGroup(ws.layout, groupId, split);
  return {
    tabs: ws.tabs,
    activeId: movingId ?? ws.activeId,
    activeGroupId: movingId ? newGroupId : ws.activeGroupId,
    groups,
    layout,
  };
}
export function closeGroupState(ws: IdeWorkspaceState, groupId: string): IdeWorkspaceState | null {
  const group = findGroup(ws, groupId);
  if (!group) {
    return null;
  }
  if (isHomeWorkspace(ws)) {
    return null;
  }
  const tabs = ws.tabs.filter((t) => !group.tabIds.includes(t.id));
  const groups = ws.groups.filter((g) => g.id !== groupId);
  if (groups.length === 0) {
    return createHomeWorkspace();
  }
  const layout = collapseLayout(ws.layout, groupId);
  const activeGroupId = ws.activeGroupId === groupId ? (groups[0]?.id ?? null) : ws.activeGroupId;
  const activeId = group.tabIds.includes(ws.activeId ?? '')
    ? (groups.find((g) => g.id === activeGroupId)?.activeId ?? null)
    : ws.activeId;
  return { tabs, activeId, activeGroupId, groups, layout };
}
