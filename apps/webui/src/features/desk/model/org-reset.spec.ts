import { afterEach, describe, expect, test } from 'bun:test';
import { QueryClient } from '@tanstack/react-query';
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
import { getActiveOrgId, setCurrentOrgId } from '@/shared/api/active-org';
import {
  clearAccess,
  notifySessionDead,
  sessionLogin,
  subscribeSessionDead,
  subscribeSessionReset,
} from '@/shared/api/session';
import { setActiveQueryClient } from '@/shared/lib/query-client';
import { useDeskStore } from './desk.store';
import { getSyncedOrgId, resetAllClientStores, setSyncedOrgId } from './org-reset';

function createMemoryStorage(): Storage {
  const map = new Map<string, string>();
  return {
    get length() {
      return map.size;
    },
    clear() {
      map.clear();
    },
    getItem(key: string) {
      return map.get(key) ?? null;
    },
    key(index: number) {
      return [...map.keys()][index] ?? null;
    },
    removeItem(key: string) {
      map.delete(key);
    },
    setItem(key: string, value: string) {
      map.set(key, value);
    },
  };
}

function stubFetch(handler: () => Promise<Response>): typeof fetch {
  return Object.assign(handler, { preconnect: () => undefined });
}

describe('resetAllClientStores', () => {
  const originalLocalStorage = globalThis.localStorage;

  afterEach(() => {
    Object.defineProperty(globalThis, 'localStorage', {
      value: originalLocalStorage,
      configurable: true,
      writable: true,
    });
  });

  test('clears all client Zustand stores, active org, syncedOrgId, source-tree cache, and React Query cache', () => {
    const storage = createMemoryStorage();
    storage.setItem('harnesys.source-tree.v1:["proj-a"]', '{"at":1,"entries":[]}');
    storage.setItem('unrelated-pref', 'keep');
    Object.defineProperty(globalThis, 'localStorage', {
      value: storage,
      configurable: true,
      writable: true,
    });

    const queryClient = new QueryClient();
    setActiveQueryClient(queryClient);
    queryClient.setQueryData(['org-agents', 'org-a'], [{ id: 'agent-a' }]);
    queryClient.setQueryData(['orgs'], { orgs: [{ orgId: 'org-a' }] });

    const abortController = new AbortController();
    setCurrentOrgId('org-a');
    setSyncedOrgId('org-a');
    useActiveOrgStore.setState({
      orgId: 'org-a',
      orgs: [{ orgId: 'org-a', name: 'Org A', role: 'relay', relayUrl: null, localDbPath: null }],
      ready: true,
    });
    useOrgActivityStore.setState({ unreadByOrg: { 'org-a': 3 } });
    useAgentStore.setState({ items: [{ id: 'a1' } as never] });
    useThreadStore.setState({ items: [{ id: 't1' } as never] });
    useThreadWorktreeStore.setState({
      byThread: {
        t1: {
          workspaceRef: { kind: 'worktree', worktreeId: 'wt-1', sourceId: 'src-1' },
          branch: 'main',
          hostId: 'h1',
        },
      },
    });
    useAutomationStore.setState({ items: [{ id: 'auto-1' } as never] });
    useIssueStore.setState({ items: [{ id: 'iss-1' } as never] });
    useIssueBoardStore.setState({ boards: [{ id: 'b1' } as never] });
    useIssueLabelStore.setState({ items: [{ id: 'lbl-1' } as never] });
    useDepartmentStore.setState({ items: [{ id: 'dept-1' } as never] });
    usePlanStore.setState({
      byThread: { t1: { threadId: 't1', status: 'running', items: [] } as never },
      loaded: { t1: true },
    });
    useActorPresenceStore.getState().applySnapshot('org-a', ['user-a'], '2026-01-01T00:00:00Z');
    useSessionStore.getState().startRun('t1', abortController, 'run-1');
    useSessionStore.setState({ mountedThreads: ['t1'], focusedThreadId: 't1' });
    useDeskStore.setState({
      inspectorTab: 'memory',
      inspectorOpen: true,
      focusedThreadId: 't1',
    });
    useIdeStore.getState().openThread('org-a', 'a1', 't1');

    resetAllClientStores(queryClient);

    expect(getSyncedOrgId()).toBeNull();
    expect(getActiveOrgId()).toBeNull();
    expect(useActiveOrgStore.getState()).toMatchObject({ orgId: null, orgs: [], ready: false });
    expect(useOrgActivityStore.getState().unreadByOrg).toEqual({});
    expect(useAgentStore.getState().items).toEqual([]);
    expect(useThreadStore.getState().items).toEqual([]);
    expect(useThreadWorktreeStore.getState().byThread).toEqual({});
    expect(useAutomationStore.getState().items).toEqual([]);
    expect(useIssueStore.getState().items).toEqual([]);
    expect(useIssueBoardStore.getState().boards).toEqual([]);
    expect(useIssueLabelStore.getState().items).toEqual([]);
    expect(useDepartmentStore.getState().items).toEqual([]);
    expect(usePlanStore.getState().byThread).toEqual({});
    expect(usePlanStore.getState().loaded).toEqual({});
    expect(useActorPresenceStore.getState().byOrg).toEqual({});
    expect(abortController.signal.aborted).toBe(true);
    expect(useSessionStore.getState().activeRuns).toEqual({});
    expect(useSessionStore.getState().mountedThreads).toEqual([]);
    expect(useSessionStore.getState().focusedThreadId).toBeNull();
    expect(useDeskStore.getState()).toMatchObject({
      inspectorTab: 'inspector',
      inspectorOpen: false,
      focusedThreadId: null,
    });
    const workspace = useIdeStore.getState().workspace;
    expect(workspace.tabs).toHaveLength(1);
    expect(workspace.tabs[0]?.kind).toBe('page');
    expect(workspace.activeId).toBe(workspace.tabs[0]?.id);
    expect(queryClient.getQueryCache().getAll()).toEqual([]);
    expect(storage.getItem('harnesys.source-tree.v1:["proj-a"]')).toBeNull();
    expect(storage.getItem('unrelated-pref')).toBe('keep');
  });

  test('can be wired to subscribeSessionDead to wipe state when session dies', () => {
    const queryClient = new QueryClient();
    queryClient.setQueryData(['org-summary', 'org-a'], { id: 'org-a' });
    setSyncedOrgId('org-a');
    setCurrentOrgId('org-a');

    const unsub = subscribeSessionDead(() => {
      resetAllClientStores(queryClient);
    });
    try {
      notifySessionDead();
      expect(getSyncedOrgId()).toBeNull();
      expect(getActiveOrgId()).toBeNull();
      expect(queryClient.getQueryCache().getAll()).toEqual([]);
    } finally {
      unsub();
    }
  });

  test('resets cached orgs, stores, and React Query cache when switching accounts or accepting an invite via sessionLogin', async () => {
    const originalFetch = globalThis.fetch;
    const storage = createMemoryStorage();
    Object.defineProperty(globalThis, 'localStorage', {
      value: storage,
      configurable: true,
      writable: true,
    });
    const queryClient = new QueryClient();
    queryClient.setQueryData(['org-agents', 'org-old'], [{ id: 'agent-old' }]);
    setSyncedOrgId('org-old');
    setCurrentOrgId('org-old');
    useActiveOrgStore.setState({
      orgId: 'org-old',
      orgs: [
        { orgId: 'org-old', name: 'Old Org', role: 'relay', relayUrl: null, localDbPath: null },
      ],
      ready: true,
    });
    useAgentStore.setState({ items: [{ id: 'agent-old' } as never] });

    const unsub = subscribeSessionReset(() => {
      resetAllClientStores(queryClient);
    });
    globalThis.fetch = stubFetch(() =>
      Promise.resolve(
        new Response(JSON.stringify({ accessToken: 'user-b-access', refreshToken: 'user-b-ref' }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        }),
      ),
    );

    try {
      await sessionLogin('user-b', 'password-b');
      expect(getSyncedOrgId()).toBeNull();
      expect(getActiveOrgId()).toBeNull();
      expect(useActiveOrgStore.getState()).toMatchObject({ orgId: null, orgs: [], ready: false });
      expect(useAgentStore.getState().items).toEqual([]);
      expect(queryClient.getQueryCache().getAll()).toEqual([]);
    } finally {
      unsub();
      globalThis.fetch = originalFetch;
      clearAccess();
    }
  });
});
