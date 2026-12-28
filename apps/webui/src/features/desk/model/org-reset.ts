import type { QueryClient } from '@tanstack/react-query';
import { useActorPresenceStore } from '@/entities/actor';
import { useAgentStore } from '@/entities/agent';
import { useAutomationStore } from '@/entities/automation';
import { useDepartmentStore } from '@/entities/department';
import { useIssueBoardStore, useIssueLabelStore, useIssueStore } from '@/entities/issue';
import { useActiveOrgStore, useOrgActivityStore } from '@/entities/org-machine';
import { usePlanStore } from '@/entities/plan';
import { useSessionStore } from '@/entities/session';
import { useThreadStore, useThreadWorktreeStore } from '@/entities/thread';
import { useIdeStore } from '@/features/ide/model/ide.store';
import { workspaceFromPersisted } from '@/features/ide/model/ide-persist';
import {
  orgAgentsQueryKey,
  orgAssignmentsQueryKey,
  orgSummaryQueryKey,
  projectQueryKey,
} from '@/shared/api';
import { setCurrentOrgId } from '@/shared/api/active-org';
import { clearSourceTreeCache } from '@/shared/api/source-tree-cache';
import { getActiveQueryClient } from '@/shared/lib/query-client';
import { useDeskStore } from './desk.store';
import { resetDeskChromeState } from './desk-chrome';

let syncedOrgId: string | null = null;

export function getSyncedOrgId(): string | null {
  return syncedOrgId;
}

export function setSyncedOrgId(orgId: string | null): void {
  syncedOrgId = orgId;
}

export function resetSyncedOrgId(): void {
  syncedOrgId = null;
}

function resetOrgEntityStores(): void {
  useAgentStore.setState({ items: [] });
  useThreadStore.setState({ items: [] });
  useThreadWorktreeStore.setState({ byThread: {} });
  useAutomationStore.setState({ items: [] });
  useIssueStore.setState({ items: [] });
  useIssueBoardStore.setState({ boards: [] });
  useIssueLabelStore.setState({ items: [] });
  useDepartmentStore.setState({ items: [] });
  usePlanStore.setState({ byThread: {}, loaded: {} });
  useActorPresenceStore.setState({ byOrg: {} });
}

export function resetOrgState(nextOrgId: string, queryClient: QueryClient): void {
  if (!nextOrgId) {
    return;
  }
  resetOrgEntityStores();
  useSessionStore.getState().resetAll();
  useDeskStore.setState({
    inspectorTab: 'inspector',
    inspectorOpen: false,
    focusedThreadId: null,
  });
  queryClient.removeQueries({ queryKey: projectQueryKey });
  queryClient.removeQueries({ queryKey: orgAgentsQueryKey });
  queryClient.removeQueries({ queryKey: orgSummaryQueryKey });
  queryClient.removeQueries({ queryKey: orgAssignmentsQueryKey });
}

/**
 * Clears all client-side session, org, desk, entity, and IDE state on sign-out,
 * session expiration, user/account switch, or invite acceptance so no cached
 * tenant data survives across accounts.
 */
export function resetAllClientStores(queryClient?: QueryClient | null): void {
  resetSyncedOrgId();
  resetDeskChromeState();
  setCurrentOrgId(null);
  useActiveOrgStore.setState({ orgId: null, orgs: [], ready: false });
  useOrgActivityStore.setState({ unreadByOrg: {} });
  resetOrgEntityStores();
  useSessionStore.getState().resetAll();
  useDeskStore.setState({
    inspectorTab: 'inspector',
    inspectorOpen: false,
    focusedThreadId: null,
  });
  useIdeStore.setState({ workspace: workspaceFromPersisted(null) });
  clearSourceTreeCache();
  const client = queryClient ?? getActiveQueryClient();
  client?.clear();
}
