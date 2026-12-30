import { useNavigate } from 'react-router';
import { useActiveOrgStore } from '@/entities/org-machine';
import { setActiveThreadId, useThreadStore } from '@/entities/thread';
import { useAgentsDisplayStore, useDeskStore } from '@/features/desk';
import { useOrgId } from '@/shared/config/location';
import { useStudioNavigation } from '@/shared/config/navigation';
import { type IdeTab, useIdeStore } from './ide.store';
import { isHomeWorkspace } from './ide-layout';
import { pathForIdeTab } from './open-ide';

export function useIdeTabNavigation() {
  const navigate = useNavigate();
  const urlOrgId = useOrgId();
  const storeOrgId = useActiveOrgStore((state) => state.orgId);
  const orgId = urlOrgId ?? storeOrgId ?? '';
  const { openDesk } = useStudioNavigation();

  const selectTab = (tab: IdeTab) => {
    useIdeStore.getState().setActive(tab.id);
    if (tab.threadId) {
      const thread = useThreadStore.getState().byId(tab.threadId);
      const currentAgentId = thread?.agentId ?? tab.agentId;
      if (useDeskStore.getState().focusedThreadId !== tab.threadId) {
        useDeskStore.getState().setFocusedThreadId(tab.threadId);
      }
      if (currentAgentId) {
        setActiveThreadId(currentAgentId, tab.threadId);
      }
    }
    const path = pathForIdeTab(orgId, tab.projectId, tab);
    if (path) {
      void navigate(path);
    }
  };

  const closeTab = (tabId: string) => {
    const before = useIdeStore.getState().workspace;
    const closing = before.tabs.find((tab) => tab.id === tabId) ?? null;
    const closingActive = before.activeId === tabId;
    useIdeStore.getState().closeTab(tabId);
    if (!closingActive) {
      return;
    }
    const after = useIdeStore.getState().workspace;
    if (after.tabs.length === 0 || isHomeWorkspace(after)) {
      if (closing?.kind === 'thread' && closing.agentId) {
        useAgentsDisplayStore.getState().expand(closing.agentId);
      }
      openDesk();
      return;
    }
    const next = after.tabs.find((tab) => tab.id === after.activeId);
    if (next) {
      selectTab(next);
    }
  };

  const cycleTab = (direction: 1 | -1): boolean => {
    const ws = useIdeStore.getState().workspace;
    const active = ws.tabs.find((tab) => tab.id === ws.activeId) ?? null;
    if (!active) {
      return false;
    }
    const group = ws.groups.find((entry) => entry.id === ws.activeGroupId);
    const orderedIds = group ? group.tabIds : ws.tabs.map((tab) => tab.id);
    if (orderedIds.length < 2) {
      return false;
    }
    const index = orderedIds.indexOf(active.id);
    if (index === -1) {
      return false;
    }
    const nextId = orderedIds[(index + direction + orderedIds.length) % orderedIds.length];
    const next = ws.tabs.find((tab) => tab.id === nextId);
    if (!next) {
      return false;
    }
    selectTab(next);
    return true;
  };

  return { orgId, selectTab, closeTab, cycleTab };
}
