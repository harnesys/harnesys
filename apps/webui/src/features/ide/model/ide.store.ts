// biome-ignore-all lint/style/noExcessiveLinesPerFile: zustand workspace store actions stay together with the tab model.
import type { PersistedIdeWorkspace, ProjectMoveItem } from '@harnesys/studio-shared';
import { create } from 'zustand';
import { setDeskWorkspaceReader, setDeskWorkspaceWriter } from '@/features/desk/model/desk-chrome';
import type { FileRef } from '@/features/open-file';
import { getActiveOrgId } from '@/shared/api/active-org';
import { randomUUID } from '@/shared/lib/random-uuid';
import { fileTabFromTarget, fileTabId } from './ide-file-tab';
import {
  closeGroupState,
  closeTabState,
  createWorkspaceWithTab,
  findGroup,
  groupOfTab,
  type IdeGroup,
  type IdeSplitSide,
  type IdeWorkspaceState,
  isHomeWorkspace,
  moveTabState,
  setSplitRatioState,
  splitGroupState,
  upsertTabState,
  withActiveTabState,
} from './ide-layout';
import { remapProjectPaths } from './ide-path-remap';
import {
  loadPersisted,
  normalizePreviewPath,
  normalizePreviewUrl,
  persist,
  previewLocationTabUpdate,
  previewPortTabUpdate,
  previewUrlTabUpdate,
  workspaceFromPersisted,
} from './ide-persist';
import { type PreviewTabOptions, previewTabFromOptions } from './ide-preview-tab';
import { normalizeIdeFilePath, tabIdFor, workflowTabId } from './ide-tab-id';
export type IdeTabKind =
  | 'thread'
  | 'file'
  | 'page'
  | 'spawn'
  | 'diff'
  | 'terminal'
  | 'board'
  | 'dashboard'
  | 'feed'
  | 'automation'
  | 'eval'
  | 'workflows'
  | 'workflow'
  | 'preview'
  | 'git-history';
export interface IdeTab {
  id: string;
  kind: IdeTabKind;
  projectId: string;
  agentId?: string;
  spawnAgentId?: string;
  threadId?: string;
  spawnId?: string;
  terminalSessionId?: string;
  boardId?: string;
  dashboardId?: string;
  feedId?: string;
  automationId?: string;
  benchId?: string;
  workflowId?: string;
  workflowRunId?: string;
  target?: FileRef;
  path?: string;
  worktreeId?: string;
  worktreeHostId?: string;
  worktreeBranch?: string;
  dirty?: boolean;
  previewPort?: number;
  previewPath?: string;
  previewTitle?: string;
  previewUrl?: string;
}
export type { IdeGroup, IdeSplitOrientation, IdeSplitSide, IdeWorkspaceState } from './ide-layout';

export interface OpenAttachmentInput {
  issueId: string;
  attachmentId: string;
  name: string;
  mediaType: string;
}

interface IdeState {
  workspace: IdeWorkspaceState;
}
type IdeStore = IdeState & {
  openPage: (projectId: string, groupId?: string, afterTabId?: string) => void;
  openThread: (
    projectId: string,
    agentId: string | null,
    threadId: string,
    replaceTabId?: string,
  ) => void;
  openSpawn: (
    projectId: string,
    agentId: string | null,
    threadId: string,
    spawnId: string,
    spawnAgentId?: string,
  ) => void;
  openFile: (target: FileRef) => void;
  openDiff: (
    projectId: string,
    path: string,
    checkout?: { worktreeId: string; hostId: string },
  ) => void;
  openBoard: (projectId: string, boardId: string, replaceTabId?: string) => void;
  openDashboard: (projectId: string, dashboardId: string) => void;
  openFeed: (projectId: string, feedId: string) => void;
  openAutomation: (projectId: string, automationId: string) => void;
  openEval: (projectId: string, benchId: string) => void;
  openWorkflows: (projectId: string) => void;
  openWorkflow: (projectId: string, workflowId: string, options?: { runId?: string }) => void;
  openTerminal: (projectId: string, sessionId: string) => void;
  openPreview: (projectId: string, options?: PreviewTabOptions, replaceTabId?: string) => void;
  openGitHistory: (projectId: string, checkout?: { worktreeId: string; hostId: string }) => void;
  setPreviewPort: (tabId: string, port: number | null) => void;
  setPreviewUrl: (tabId: string, url: string | null) => void;
  setPreviewLocation: (tabId: string, path: string, title?: string) => void;
  closeTab: (tabId: string) => void;
  closeAll: () => void;
  closeProjectTabs: (projectId: string) => void;
  setActive: (tabId: string) => void;
  setFileDirty: (target: FileRef, dirty: boolean) => void;
  closeByEntity: (
    projectId: string,
    kind: IdeTabKind,
    entityId: string,
    worktreeId?: string,
  ) => void;
  remapPaths: (projectId: string, moves: ProjectMoveItem[], worktreeId?: string) => void;
  reorderTab: (fromId: string, toId: string, after: boolean) => void;
  moveTab: (tabId: string, toGroupId: string, anchorTabId: string | null, after?: boolean) => void;
  splitGroup: (groupId: string, side: IdeSplitSide, tabId?: string) => void;
  closeGroup: (groupId: string) => void;
  setSplitRatio: (splitId: string, ratio: number) => void;
};
function withWs(
  state: IdeState,
  next: IdeWorkspaceState | null,
): IdeState | Pick<IdeStore, 'workspace'> {
  return next ? { workspace: next } : state;
}
export const useIdeStore = create<IdeStore>((set) => ({
  workspace: loadPersisted(),
  openPage: (projectId, groupId, afterTabId) =>
    set((state) => {
      const ws = state.workspace;
      if (isHomeWorkspace(ws)) {
        return state;
      }
      const group =
        (groupId ? findGroup(ws, groupId) : null) ??
        findGroup(ws, ws.activeGroupId ?? '') ??
        ws.groups[0];
      const tab: IdeTab = {
        id: tabIdFor('page', projectId, randomUUID()),
        kind: 'page',
        projectId,
      };
      if (!group) {
        return { workspace: createWorkspaceWithTab(tab) };
      }
      const anchorIdx = afterTabId ? group.tabIds.indexOf(afterTabId) : -1;
      const tabIds = [...group.tabIds];
      tabIds.splice(anchorIdx === -1 ? tabIds.length : anchorIdx + 1, 0, tab.id);
      return {
        workspace: {
          ...ws,
          tabs: [...ws.tabs, tab],
          activeId: tab.id,
          activeGroupId: group.id,
          groups: ws.groups.map((entry) =>
            entry.id === group.id ? { ...entry, tabIds, activeId: tab.id } : entry,
          ),
        },
      };
    }),
  openThread: (projectId, agentId, threadId, replaceTabId) =>
    set((state) => {
      const id = tabIdFor('thread', projectId, threadId);
      const tab: IdeTab = {
        id,
        kind: 'thread',
        projectId,
        ...(agentId ? { agentId } : {}),
        threadId,
      };
      return withWs(state, upsertTabState(state.workspace, tab, replaceTabId));
    }),
  openSpawn: (projectId, agentId, threadId, spawnId, spawnAgentId) =>
    set((state) => {
      const id = tabIdFor('spawn', projectId, `${threadId}:${spawnId}`);
      const tab: IdeTab = {
        id,
        kind: 'spawn',
        projectId,
        ...(agentId ? { agentId } : {}),
        spawnAgentId,
        threadId,
        spawnId,
      };
      return withWs(state, upsertTabState(state.workspace, tab));
    }),
  openFile: (target) =>
    set((state) =>
      withWs(
        state,
        upsertTabState(state.workspace, fileTabFromTarget(target, getActiveOrgId() ?? '', false)),
      ),
    ),
  openDiff: (projectId, path, checkout) =>
    set((state) => {
      const normalized = normalizeIdeFilePath(path);
      const key = checkout ? `wt:${checkout.worktreeId}:${normalized}` : normalized;
      const id = tabIdFor('diff', projectId, key);
      const tab: IdeTab = {
        id,
        kind: 'diff',
        projectId,
        path: normalized,
        ...(checkout ? { worktreeId: checkout.worktreeId, worktreeHostId: checkout.hostId } : {}),
      };
      return withWs(state, upsertTabState(state.workspace, tab));
    }),
  openBoard: (projectId, boardId, replaceTabId) =>
    set((state) => {
      const id = tabIdFor('board', projectId, boardId);
      const tab: IdeTab = { id, kind: 'board', projectId, boardId };
      return withWs(state, upsertTabState(state.workspace, tab, replaceTabId));
    }),
  openDashboard: (projectId, dashboardId) =>
    set((state) => {
      const id = tabIdFor('dashboard', projectId, dashboardId);
      const tab: IdeTab = { id, kind: 'dashboard', projectId, dashboardId };
      return withWs(state, upsertTabState(state.workspace, tab));
    }),
  openFeed: (projectId, feedId) =>
    set((state) => {
      const id = tabIdFor('feed', projectId, feedId);
      const tab: IdeTab = { id, kind: 'feed', projectId, feedId };
      return withWs(state, upsertTabState(state.workspace, tab));
    }),
  openAutomation: (projectId, automationId) =>
    set((state) => {
      const id = tabIdFor('automation', projectId, automationId);
      const tab: IdeTab = { id, kind: 'automation', projectId, automationId };
      return withWs(state, upsertTabState(state.workspace, tab));
    }),
  openEval: (projectId, benchId) =>
    set((state) => {
      const id = tabIdFor('eval', projectId, benchId);
      const tab: IdeTab = { id, kind: 'eval', projectId, benchId };
      return withWs(state, upsertTabState(state.workspace, tab));
    }),
  openWorkflows: (projectId) =>
    set((state) => {
      const id = tabIdFor('workflows', projectId, 'library');
      const tab: IdeTab = { id, kind: 'workflows', projectId };
      return withWs(state, upsertTabState(state.workspace, tab));
    }),
  openWorkflow: (projectId, workflowId, options) =>
    set((state) => {
      const id = workflowTabId(projectId, workflowId, options?.runId);
      const tab: IdeTab = {
        id,
        kind: 'workflow',
        projectId,
        workflowId,
        ...(options?.runId ? { workflowRunId: options.runId } : {}),
      };
      return withWs(state, upsertTabState(state.workspace, tab));
    }),
  openTerminal: (projectId, sessionId) =>
    set((state) => {
      const id = tabIdFor('terminal', projectId, sessionId);
      const tab: IdeTab = {
        id,
        kind: 'terminal',
        projectId,
        terminalSessionId: sessionId,
      };
      return withWs(state, upsertTabState(state.workspace, tab));
    }),
  openPreview: (projectId, options, replaceTabId) =>
    set((state) => {
      const id = tabIdFor('preview', projectId, options?.key ?? randomUUID());
      const tab = previewTabFromOptions(
        id,
        projectId,
        options,
        normalizePreviewPath,
        normalizePreviewUrl,
      );
      return withWs(state, upsertTabState(state.workspace, tab, replaceTabId));
    }),
  openGitHistory: (projectId, checkout) =>
    set((state) => {
      const key = checkout ? `wt:${checkout.worktreeId}` : 'log';
      const id = tabIdFor('git-history', projectId, key);
      const tab: IdeTab = {
        id,
        kind: 'git-history',
        projectId,
        ...(checkout ? { worktreeId: checkout.worktreeId, worktreeHostId: checkout.hostId } : {}),
      };
      return withWs(state, upsertTabState(state.workspace, tab));
    }),
  setPreviewPort: (tabId, port) =>
    set((state) => {
      const next = previewPortTabUpdate(state.workspace, tabId, port);
      return next ? { workspace: next } : state;
    }),
  setPreviewUrl: (tabId, url) =>
    set((state) => {
      const next = previewUrlTabUpdate(state.workspace, tabId, url);
      return next ? { workspace: next } : state;
    }),
  setPreviewLocation: (tabId, path, title) =>
    set((state) => {
      const next = previewLocationTabUpdate(state.workspace, tabId, path, title);
      return next ? { workspace: next } : state;
    }),
  closeTab: (tabId) => set((state) => withWs(state, closeTabState(state.workspace, tabId))),
  closeAll: () =>
    set((state) => (isHomeWorkspace(state.workspace) ? state : { workspace: loadPersisted() })),
  closeProjectTabs: (projectId) =>
    set((state) => {
      let ws = state.workspace;
      for (const tab of [...ws.tabs]) {
        if (tab.projectId !== projectId) {
          continue;
        }
        ws = closeTabState(ws, tab.id) ?? ws;
      }
      return { workspace: ws };
    }),
  setActive: (tabId) => set((state) => withWs(state, withActiveTabState(state.workspace, tabId))),
  setFileDirty: (target, dirty) =>
    set((state) => {
      const id = fileTabId(target, getActiveOrgId() ?? '');
      const idx = state.workspace.tabs.findIndex((t) => t.id === id);
      if (idx === -1 || state.workspace.tabs[idx]?.dirty === dirty) {
        return state;
      }
      return {
        workspace: {
          ...state.workspace,
          tabs: state.workspace.tabs.map((t) => (t.id === id ? { ...t, dirty } : t)),
        },
      };
    }),
  closeByEntity: (projectId, kind, entityId, worktreeId) =>
    set((state) => {
      if (kind === 'workflow') {
        let ws = state.workspace;
        for (const tab of [...ws.tabs]) {
          if (
            tab.kind === 'workflow' &&
            tab.projectId === projectId &&
            tab.workflowId === entityId
          ) {
            ws = closeTabState(ws, tab.id) ?? ws;
          }
        }
        return withWs(state, ws);
      }
      return withWs(
        state,
        closeTabState(
          state.workspace,
          kind === 'file'
            ? fileTabId(
                {
                  source: 'project',
                  projectId,
                  path: entityId,
                  ...(worktreeId ? { worktreeId } : {}),
                },
                projectId,
              )
            : tabIdFor(kind, projectId, entityId),
        ),
      );
    }),
  remapPaths: (projectId, moves, worktreeId) =>
    set((state) => {
      if (moves.length === 0) {
        return state;
      }
      const next = remapProjectPaths(state.workspace, moves, projectId, worktreeId);
      return next ? { workspace: next } : state;
    }),
  reorderTab: (fromId, toId, after) =>
    set((state) => {
      const group = groupOfTab(state.workspace, fromId);
      if (!group) {
        return state;
      }
      return withWs(state, moveTabState(state.workspace, fromId, group.id, toId, after));
    }),
  moveTab: (tabId, toGroupId, anchorTabId, after) =>
    set((state) =>
      withWs(state, moveTabState(state.workspace, tabId, toGroupId, anchorTabId, after)),
    ),
  splitGroup: (groupId, side, tabId) =>
    set((state) =>
      withWs(state, splitGroupState(state.workspace, groupId, side, randomUUID(), tabId)),
    ),
  closeGroup: (groupId) => set((state) => withWs(state, closeGroupState(state.workspace, groupId))),
  setSplitRatio: (splitId, ratio) =>
    set((state) => withWs(state, setSplitRatioState(state.workspace, splitId, ratio))),
}));
function toPersistedWorkspace(workspace: IdeWorkspaceState): PersistedIdeWorkspace {
  return { ...workspace, tabs: workspace.tabs.map((tab) => ({ ...tab, kind: tab.kind as never })) };
}
useIdeStore.subscribe((state) => persist(toPersistedWorkspace(state.workspace)));
setDeskWorkspaceReader(() => toPersistedWorkspace(useIdeStore.getState().workspace));
setDeskWorkspaceWriter((persisted) => {
  useIdeStore.setState({ workspace: workspaceFromPersisted(persisted) });
});
export function useIdeTabs(): IdeWorkspaceState {
  return useIdeStore((state) => state.workspace);
}
export function useIdeGroup(groupId: string): IdeGroup | null {
  return useIdeStore((state) => state.workspace.groups.find((g) => g.id === groupId) ?? null);
}
