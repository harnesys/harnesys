import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import { useNavigate } from 'react-router';
import { useAgentStore } from '@/entities/agent';
import { approvalsScopeKey } from '@/entities/approval';
import { useActiveOrgStore, useOrgActivityStore } from '@/entities/org-machine';
import { permissionRulesQueryKey } from '@/entities/permission-rule/api/permission-rule';
import { useProjects } from '@/entities/project';
import { useSessionStore } from '@/entities/session';
import { useThreadStore } from '@/entities/thread';
import {
  dispatchThreadEvents,
  resyncThreadEvents,
} from '@/features/send-message/model/thread-events';
import { appMetaQuery, watchDeskEvents, watchThreadErrors } from '@/shared/api';
import {
  watchApprovalEvents,
  watchResync,
  watchSourceChanges,
  watchTerminalEvents,
  watchThreadEvents,
  watchThreadLogChanged,
} from '@/shared/api/events';
import { isLocalFileWrite, sourceFilesTreeQueryKey } from '@/shared/api/files';
import { rememberProjectNode, rememberSelfNode } from '@/shared/api/fleet';
import { gitStatusQueryKey } from '@/shared/api/git';
import { inboxScopeKey } from '@/shared/api/inbox';
import { projectQueryKey } from '@/shared/api/project-base';
import { sourcesListQueryKey } from '@/shared/api/sources';
import { studioFocusProjectId, useStudioLocation } from '@/shared/config/location';
import { studioPath } from '@/shared/config/routes';
import { playNotifySound } from '@/shared/lib/notification-sound';
import { useAgentsDisplayStore } from '../model/agents-display.store';
import { applyDeskEvent } from '../model/apply-desk-event';
import { ensureApprovalChimeUnlock, notifyApprovalRequested } from '../model/approval-chime';
import { useDeskStore } from '../model/desk.store';
import { hydrateDeskChrome } from '../model/desk-chrome';
import { deskTerminalsKey } from '../model/desk-queries';
import { useDeskOrgExtrasSync, useDeskReady, useDeskStoreSync } from '../model/desk-store-sync';
import { refreshThread } from '../model/refresh-thread';
import {
  createRunToastNav,
  toastApprovalRequested,
  toastRunFailed,
  toastRunFinished,
  toastRunWaiting,
} from '../model/run-attention-toast';
import { syncThreadsFromServer } from '../model/sync-threads';
import { useNotificationsSync } from '../model/use-notifications-sync';
import { useThreadViewerSync } from '../model/use-thread-viewer-sync';
export function DeskSync() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { orgId, focus } = useStudioLocation();
  const storeOrgId = useActiveOrgStore((state) => state.orgId);
  const orgs = useActiveOrgStore((state) => state.orgs);
  const projectId = studioFocusProjectId(focus);
  const activeOrgId = orgId ?? storeOrgId;
  const projectDeskFocus = focus.kind === 'thread' || focus.kind === 'spawn';
  const deskReadyScope = projectDeskFocus ? projectId : null;
  const projectScopeId =
    projectDeskFocus && projectId && projectId !== activeOrgId ? projectId : null;
  const projectQuery = useProjects();
  const lastSelfNodeRef = useRef<string | null>(null);
  const visibleReady = useDeskReady(deskReadyScope);
  useDeskStoreSync(activeOrgId ?? null, { orgEntities: true });
  useDeskStoreSync(projectScopeId);
  useDeskOrgExtrasSync(activeOrgId ?? null);
  useNotificationsSync(activeOrgId ?? null);
  useThreadViewerSync(activeOrgId ?? null);
  const { data: meta } = useQuery(appMetaQuery(orgId));
  const remoteProjects = useMemo(() => {
    const remote = new Set<string>();
    if (meta?.nodeId && projectQuery.data) {
      for (const item of projectQuery.data) {
        if (item.hostId && item.hostId !== meta.nodeId) {
          remote.add(item.id);
        }
      }
    }
    return remote;
  }, [meta, projectQuery.data]);
  useEffect(() => {
    if (meta?.nodeId) {
      const firstKnown = lastSelfNodeRef.current !== meta.nodeId;
      lastSelfNodeRef.current = meta.nodeId;
      rememberSelfNode(meta.nodeId);
      if (firstKnown) {
        void queryClient.invalidateQueries({ queryKey: ['sources'] });
      }
    }
    if (projectQuery.data) {
      for (const item of projectQuery.data) {
        if (item.hostId) {
          rememberProjectNode(item.id, item.hostId);
        }
      }
    }
  }, [meta, projectQuery.data, queryClient]);
  useLayoutEffect(() => {
    if (!activeOrgId) {
      return;
    }
    void hydrateDeskChrome(activeOrgId).catch(() => {});
  }, [activeOrgId]);
  useEffect(() => {
    if (orgs.length === 0) {
      return;
    }
    const cleanups = orgs.map((org) =>
      watchDeskEvents(org.orgId, (event) => applyDeskEvent(event, { orgId: org.orgId, navigate })),
    );
    return () => {
      for (const cleanup of cleanups) {
        cleanup();
      }
    };
  }, [orgs, navigate]);
  useEffect(() => {
    if (orgs.length === 0) {
      return;
    }
    const cleanups = orgs.map((org) =>
      watchThreadEvents(org.orgId, dispatchThreadEvents, {
        onOpen: () => {
          void resyncThreadEvents(org.orgId);
        },
      }),
    );
    return () => {
      for (const cleanup of cleanups) {
        cleanup();
      }
    };
  }, [orgs]);
  useEffect(() => {
    if (orgs.length === 0) {
      return;
    }
    const cleanups = orgs.map((org) =>
      watchThreadLogChanged(org.orgId, (frame) => {
        useSessionStore.getState().applyDeletions(frame.threadId, frame.deletions);
        const session = useSessionStore.getState();
        if (session.history[frame.threadId] === undefined) {
          return;
        }
        session.setHistoryCursor(frame.threadId, frame.serverMax);
        void refreshThread(frame.threadId);
      }),
    );
    return () => {
      for (const cleanup of cleanups) {
        cleanup();
      }
    };
  }, [orgs]);
  useEffect(() => {
    if (orgs.length === 0) {
      return;
    }
    const cleanups = orgs.map((org) =>
      watchResync(org.orgId, (frame) => {
        if (frame.orgId !== org.orgId) {
          return;
        }
        void resyncThreadEvents(org.orgId);
        void queryClient.invalidateQueries({ queryKey: inboxScopeKey(org.orgId) });
        void queryClient.invalidateQueries({ queryKey: approvalsScopeKey(org.orgId) });
      }),
    );
    return () => {
      for (const cleanup of cleanups) {
        cleanup();
      }
    };
  }, [orgs, queryClient]);
  useEffect(() => {
    if (!activeOrgId) {
      return;
    }
    return watchTerminalEvents((eventOrgId) => {
      if (eventOrgId === activeOrgId) {
        void queryClient.invalidateQueries({ queryKey: deskTerminalsKey });
      }
    });
  }, [activeOrgId, queryClient]);
  useEffect(() => {
    if (!activeOrgId) {
      return;
    }
    useOrgActivityStore.getState().clear(activeOrgId);
  }, [activeOrgId]);
  useEffect(() => {
    if (!activeOrgId) {
      return;
    }
    const nav = createRunToastNav(activeOrgId, (to) => void navigate(to));
    return watchThreadErrors((eventOrgId, event) => {
      if (eventOrgId !== activeOrgId) {
        return;
      }
      if (event.type === 'failed') {
        useThreadStore.getState().setLastError(event.threadId, {
          runId: event.runId,
          message: event.message,
          at: event.at,
        });
        useThreadStore.getState().markUnread(event.threadId);
        playNotifySound({
          kind: 'thread-finished',
          threadId: event.threadId,
          viewing: useThreadStore.getState().isViewingAtEnd?.(event.threadId) ?? false,
        });
        toastRunFailed(event.threadId, event.runId, event.message, nav);
        void refreshThread(event.threadId, { force: true });
        return;
      }
      if (event.type === 'parked') {
        toastRunWaiting(event.threadId, event.runId, nav);
        void refreshThread(event.threadId, { force: true });
        void syncThreadsFromServer(activeOrgId);
        return;
      }
      if (event.type === 'finished') {
        toastRunFinished(event.threadId, event.runId, event.status, nav);
        void refreshThread(event.threadId, { force: true });
        void syncThreadsFromServer(activeOrgId);
        return;
      }
      if (event.type === 'cleared') {
        useThreadStore.getState().setLastError(event.threadId, null);
        void refreshThread(event.threadId, { force: true });
        return;
      }
    });
  }, [activeOrgId, navigate]);
  useEffect(() => {
    if (!activeOrgId) {
      return;
    }
    ensureApprovalChimeUnlock();
    const nav = createRunToastNav(activeOrgId, (to) => void navigate(to));
    return watchApprovalEvents((eventOrgId, frame) => {
      if (eventOrgId !== activeOrgId) {
        return;
      }
      if (frame.type === 'requested') {
        notifyApprovalRequested(frame.approval.id);
        toastApprovalRequested(frame.approval, nav);
      }
      if (frame.type === 'decided') {
        void queryClient.invalidateQueries({
          queryKey: [...permissionRulesQueryKey, activeOrgId],
        });
      }
      void queryClient.invalidateQueries({ queryKey: approvalsScopeKey(activeOrgId) });
      void queryClient.invalidateQueries({ queryKey: inboxScopeKey(activeOrgId) });
      if (frame.approval.threadId) {
        void refreshThread(frame.approval.threadId);
      }
    });
  }, [activeOrgId, queryClient, navigate]);
  useEffect(() => {
    if (!activeOrgId) {
      return;
    }
    return watchSourceChanges((frame) => {
      if (frame.orgId !== activeOrgId) {
        return;
      }
      if (frame.event.kind === 'registry') {
        void queryClient.invalidateQueries({ queryKey: sourcesListQueryKey(frame.orgId) });
        void queryClient.invalidateQueries({ queryKey: projectQueryKey });
        return;
      }
      if (remoteProjects.has(frame.sourceId)) {
        return;
      }
      if (frame.event.kind === 'git') {
        void queryClient.invalidateQueries({
          queryKey: gitStatusQueryKey(frame.sourceId),
          exact: false,
        });
        return;
      }
      const changedPath = frame.event.changedPath;
      if (!changedPath) {
        return;
      }
      if (frame.event.fileKind === 'create' || frame.event.fileKind === 'delete') {
        void queryClient.invalidateQueries({
          queryKey: sourceFilesTreeQueryKey(frame.sourceId),
          exact: false,
        });
      }
      if (!isLocalFileWrite(frame.sourceId, changedPath)) {
        void queryClient.invalidateQueries({
          queryKey: ['source-file-content', frame.sourceId, changedPath],
        });
      }
    });
  }, [activeOrgId, queryClient, remoteProjects]);
  useEffect(() => {
    if (!projectId || projectQuery.status === 'pending' || !visibleReady) {
      return;
    }
    const hasProject = projectQuery.data?.some((item) => item.id === projectId) ?? false;
    if (!hasProject) {
      return;
    }
    const threads = useThreadStore.getState().items.filter((item) => item.orgId === projectId);
    if (focus.kind === 'thread') {
      const thread = threads.find((item) => item.id === focus.threadId);
      if (!thread) {
        const fallback = fallbackAgentId(projectId);
        if (fallback) {
          revealAgent(fallback);
        }
        void navigate(studioPath.desk(orgId ?? storeOrgId ?? ''), { replace: true });
      }
    }
  }, [
    projectId,
    focus,
    visibleReady,
    projectQuery.status,
    projectQuery.data,
    navigate,
    orgId,
    storeOrgId,
  ]);
  return null;
}

function revealAgent(agentId: string): void {
  useAgentsDisplayStore.getState().expand(agentId);
}
function fallbackAgentId(projectId: string): string | null {
  const agents = useAgentStore.getState().items.filter((item) => item.orgId === projectId);
  const known = new Set(agents.map((item) => item.id));
  const focusedThreadId = useDeskStore.getState().focusedThreadId;
  const focusedThread = focusedThreadId
    ? (useThreadStore.getState().byId(focusedThreadId) ?? null)
    : null;
  const focusedMemberId =
    focusedThread?.members.find((member) => known.has(member.actor.id))?.actor.id ?? null;
  const candidates = [focusedMemberId, agents.length === 1 ? (agents[0]?.id ?? null) : null];
  return candidates.find((id) => id && known.has(id)) ?? null;
}
