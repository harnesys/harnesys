import { useQuery } from '@tanstack/react-query';
import { lazy, Suspense, useEffect, useState } from 'react';
import { toClientAgentFromPublic, useAgentStore } from '@/entities/agent';
import { toClientThread, useThreadStore } from '@/entities/thread';
import { type IdeTab, useIdeStore } from '@/features/ide';
import { BoardSurface } from '@/features/manage-issues';
import { type FileRef, fileRefKey, fileRefKind, isTextFileRef } from '@/features/open-file';
import { HitlPrompt } from '@/features/send-message';
import {
  SourceControlDiffPage,
  SourceControlHistoryPage,
  tabCheckout,
} from '@/features/source-control';
import { ApiError, getOrgAgent, getThreadSummary } from '@/shared/api';
import { useOrgId } from '@/shared/config/location';
import { useStudioNavigation } from '@/shared/config/navigation';
import { TabPauseBoundary } from '@/shared/lib/tab-pause';
import { AppBackground } from '@/shared/ui/app-background';
import { Spinner } from '@/shared/ui/spinner';
import { useTheme } from '@/shared/ui/theme-provider';
import { ChatComposer } from '@/widgets/chat-composer';
import { SpawnView, ThreadPanel, useThreadHistoryPrefetch } from '@/widgets/chat-transcript';
import { AddonViewerFrame, FileRefPreview, TextEditor, useAddonViewer } from '@/widgets/file-pane';
import { IdeHome } from '@/widgets/ide-home';
import { PreviewTabContent } from '@/widgets/preview-pane';
import { ThreadDock } from '@/widgets/thread-dock';
import { ThreadHeader } from '@/widgets/thread-header';
import { JournalComposer, ThreadJournal } from '@/widgets/thread-journal';
import { MobileTabPageHeader } from './mobile-tab-page-header';

const DashboardSurface = lazy(() =>
  import('@/features/dashboards/ui/dashboard-surface').then((module) => ({
    default: module.DashboardSurface,
  })),
);
const FeedSurface = lazy(() =>
  import('@/features/feeds/ui/feed-surface').then((module) => ({
    default: module.FeedSurface,
  })),
);
const TerminalView = lazy(() =>
  import('@/widgets/terminal-pane').then((module) => ({ default: module.TerminalView })),
);
const AutomationSurface = lazy(() =>
  import('@/features/manage-automations/ui/automation-surface').then((module) => ({
    default: module.AutomationSurface,
  })),
);
const EvalBenchSurface = lazy(() =>
  import('@/features/eval-bench/ui/eval-bench-page').then((module) => ({
    default: module.EvalBenchSurface,
  })),
);
const WorkflowsLibrarySurface = lazy(() =>
  import('@/features/workflows/library').then((module) => ({
    default: module.WorkflowsLibrarySurface,
  })),
);
const WorkflowDetailSurface = lazy(() =>
  import('@/features/workflows/editor').then((module) => ({
    default: module.WorkflowDetailSurface,
  })),
);

function SurfaceFallback() {
  return (
    <div className="flex min-h-0 flex-1 items-center justify-center text-muted-foreground">
      <Spinner className="size-5" />
    </div>
  );
}

function isNotFound(error: Error | null): boolean {
  return error instanceof ApiError && error.status === 404;
}

function useCloseMissingTab(tabId: string, isMissing: boolean): void {
  const { openDesk } = useStudioNavigation();
  useEffect(() => {
    if (!isMissing) {
      return;
    }
    const { workspace, closeTab } = useIdeStore.getState();
    const wasActive = workspace.activeId === tabId;
    closeTab(tabId);
    if (wasActive) {
      openDesk();
    }
  }, [isMissing, openDesk, tabId]);
}

function ThreadTabContent({
  tab,
  threadId,
  active,
}: {
  tab: IdeTab;
  threadId: string;
  active: boolean;
}) {
  const { background } = useTheme();
  const orgId = useOrgId() ?? tab.projectId;
  useThreadHistoryPrefetch(threadId);
  const thread = useThreadStore((state) => state.items.find((item) => item.id === threadId));
  const agentId = thread?.agentId ?? null;
  const agent = useAgentStore((state) =>
    agentId ? state.items.find((item) => item.id === agentId) : undefined,
  );
  const threadQuery = useQuery({
    queryKey: ['thread-detail', threadId],
    queryFn: () => getThreadSummary(threadId),
    enabled: !thread,
    retry: false,
  });
  const agentQuery = useQuery({
    queryKey: ['thread-agent', agentId],
    queryFn: () => getOrgAgent(orgId, agentId ?? ''),
    enabled: agentId !== null && !agent,
    retry: false,
  });
  const needsAgent = thread !== undefined && thread.kind !== 'group' && thread.kind !== 'direct';
  // A departed or deleted agent must not make the thread unreachable: the
  // transcript stays readable and the thread can still be archived/deleted.
  const agentUnavailable = needsAgent && !agent && (agentId === null || agentQuery.isError);
  const isMissing = !thread && isNotFound(threadQuery.error);
  useCloseMissingTab(tab.id, isMissing);
  useEffect(() => {
    if (threadQuery.data) {
      useThreadStore.getState().upsert(toClientThread(threadQuery.data));
    }
  }, [threadQuery.data]);
  useEffect(() => {
    if (agentQuery.data) {
      useAgentStore.getState().upsert(toClientAgentFromPublic(agentQuery.data));
    }
  }, [agentQuery.data]);
  if (!thread) {
    if (isMissing) {
      return (
        <div
          className="flex flex-1 items-center justify-center text-muted-foreground text-sm"
          data-testid="ide-thread-missing"
        >
          Thread not found
        </div>
      );
    }
    return (
      <div
        className="flex flex-1 items-center justify-center text-muted-foreground text-sm"
        data-testid="ide-thread-loading"
      >
        Loading…
      </div>
    );
  }
  if (thread.kind === 'workflow') {
    return (
      <div
        className="relative flex min-h-0 flex-1 flex-col overflow-hidden"
        data-testid="ide-thread"
      >
        <AppBackground variant={background} />
        <div className="relative z-10 flex min-h-0 flex-1 flex-col">
          <ThreadHeader thread={thread} agent={agent ?? null} projectId={tab.projectId} />
          <div className="relative flex min-h-0 flex-1 flex-col overflow-hidden">
            <div className="relative min-h-0 flex-1 overflow-hidden">
              <div className="absolute inset-0">
                <ThreadPanel threadId={thread.id} agent={agent ?? null} active={active} />
              </div>
            </div>
            <HitlPrompt threadId={thread.id} />
            <ChatComposer key={thread.id} thread={thread} agent={agent ?? null} />
          </div>
        </div>
      </div>
    );
  }
  if (
    thread.kind === 'chat' ||
    thread.kind === 'group' ||
    thread.kind === 'direct' ||
    thread.kind === 'subagent'
  ) {
    return (
      <div
        className="relative flex min-h-0 flex-1 flex-col overflow-hidden"
        data-testid="ide-thread"
      >
        <AppBackground variant={background} />
        <div className="relative z-10 flex min-h-0 flex-1 flex-col">
          <ThreadHeader thread={thread} agent={agent ?? null} projectId={tab.projectId} />
          <div className="relative flex min-h-0 flex-1 flex-col overflow-hidden">
            <div className="relative min-h-0 flex-1 overflow-hidden">
              <div className="absolute inset-0">
                <ThreadPanel threadId={thread.id} agent={agent ?? null} active={active} />
              </div>
            </div>
            <HitlPrompt threadId={thread.id} />
            {agentUnavailable ? (
              <AgentUnavailableNotice />
            ) : (
              <ChatComposer key={thread.id} thread={thread} agent={agent ?? null} />
            )}
          </div>
        </div>
      </div>
    );
  }
  return (
    <div className="relative flex min-h-0 flex-1 flex-col overflow-hidden" data-testid="ide-thread">
      <AppBackground variant={background} />
      <div className="relative z-10 flex min-h-0 flex-1 flex-col">
        <ThreadHeader thread={thread} agent={agent ?? null} projectId={tab.projectId} />
        <div className="relative flex min-h-0 flex-1 flex-col overflow-hidden">
          <ThreadJournal threadId={thread.id} agent={agent ?? null} active={active} />
          <HitlPrompt />
          {agentUnavailable || !agent ? (
            <AgentUnavailableNotice />
          ) : (
            <JournalComposer key={thread.id} thread={thread} agent={agent} />
          )}
          <ThreadDock threadId={thread.id} issueId={thread.issueId} />
        </div>
      </div>
    </div>
  );
}

function AgentUnavailableNotice() {
  return (
    <div
      className="mx-auto w-full max-w-3xl shrink-0 px-4 pb-3"
      data-testid="thread-agent-unavailable"
    >
      <div className="rounded-xl border border-dashed px-3 py-2.5 text-muted-foreground text-xs">
        This agent is no longer available. Thread history is read-only; you can still archive or
        delete this thread from the thread menu.
      </div>
    </div>
  );
}

function FileTabContent({
  target,
  dirty,
  active,
}: {
  target: FileRef;
  dirty: boolean;
  active: boolean;
}) {
  const orgId = useOrgId();
  const project = target.source === 'project' ? target : null;
  const viewer = useAddonViewer(orgId, project?.path ?? '');
  if (orgId && project && viewer) {
    return (
      <div className="flex min-h-0 flex-1 flex-col" data-testid="ide-file">
        <AddonViewerFrame
          key={project.path}
          orgId={orgId}
          projectId={project.projectId}
          path={project.path}
          viewer={viewer}
        />
      </div>
    );
  }
  const kind = fileRefKind(target);
  return (
    <div className="flex min-h-0 flex-1 flex-col" data-testid="ide-file">
      {isTextFileRef(target) ? (
        <TextEditor key={fileRefKey(target)} target={target} dirty={dirty} active={active} />
      ) : (
        <FileRefPreview target={target} kind={kind} />
      )}
    </div>
  );
}

export function IdeGroupContent({ tabs, activeTab }: { tabs: IdeTab[]; activeTab: IdeTab | null }) {
  // Mount each tab on first activation and keep it mounted (hidden) while it
  // stays open, so switching tabs preserves component state and avoids
  // re-fetching/rebuilding the page.
  const activeTabId = activeTab?.id ?? null;
  const [mountedIds, setMountedIds] = useState<Set<string>>(
    () => new Set(activeTabId ? [activeTabId] : []),
  );
  useEffect(() => {
    if (!activeTabId) {
      return;
    }
    setMountedIds((prev) => {
      if (prev.has(activeTabId)) {
        return prev;
      }
      const next = new Set(prev);
      next.add(activeTabId);
      return next;
    });
  }, [activeTabId]);
  const renderedTabs = tabs.filter((tab) => mountedIds.has(tab.id) || tab.id === activeTabId);
  return (
    <>
      {renderedTabs.map((tab) => {
        const active = tab.id === activeTab?.id;
        return (
          <div
            key={tab.id}
            className={active ? 'flex min-h-0 flex-1 flex-col' : 'hidden'}
            aria-hidden={active ? undefined : true}
          >
            <TabPauseBoundary paused={!active}>
              <IdeTabContent tab={tab} projectId={tab.projectId} active={active} />
            </TabPauseBoundary>
          </div>
        );
      })}
      {!activeTab && tabs.length === 0 && (
        <div className="flex flex-1 items-center justify-center text-muted-foreground text-sm">
          No tab
        </div>
      )}
    </>
  );
}

export function IdeTabContent({
  tab,
  projectId,
  active = true,
}: {
  tab: IdeTab;
  projectId: string;
  active?: boolean;
}) {
  const orgId = useOrgId();
  const { background } = useTheme();
  const dashboardOrgId = orgId ?? projectId;
  if (tab.kind === 'thread' && tab.threadId) {
    return <ThreadTabContent tab={tab} threadId={tab.threadId} active={active} />;
  }
  if (tab.kind === 'board' && tab.boardId) {
    return <BoardSurface projectId={projectId} boardId={tab.boardId} />;
  }
  if (tab.kind === 'dashboard' && tab.dashboardId) {
    return (
      <Suspense fallback={<SurfaceFallback />}>
        <DashboardSurface orgId={dashboardOrgId} dashboardId={tab.dashboardId} />
      </Suspense>
    );
  }
  if (tab.kind === 'feed' && tab.feedId) {
    return (
      <Suspense fallback={<SurfaceFallback />}>
        <FeedSurface orgId={orgId ?? tab.projectId} feedId={tab.feedId} />
      </Suspense>
    );
  }
  if (tab.kind === 'automation' && tab.automationId) {
    return (
      <Suspense fallback={<SurfaceFallback />}>
        <AutomationSurface orgId={orgId ?? tab.projectId} automationId={tab.automationId} />
      </Suspense>
    );
  }
  if (tab.kind === 'eval' && tab.benchId) {
    return (
      <Suspense fallback={<SurfaceFallback />}>
        <EvalBenchSurface orgId={orgId ?? tab.projectId} benchId={tab.benchId} />
      </Suspense>
    );
  }
  if (tab.kind === 'workflows') {
    return (
      <Suspense fallback={<SurfaceFallback />}>
        <WorkflowsLibrarySurface orgId={orgId ?? tab.projectId} />
      </Suspense>
    );
  }
  if (tab.kind === 'workflow' && tab.workflowId) {
    return (
      <Suspense fallback={<SurfaceFallback />}>
        <WorkflowDetailSurface
          orgId={orgId ?? tab.projectId}
          workflowId={tab.workflowId}
          runId={tab.workflowRunId}
        />
      </Suspense>
    );
  }
  if (tab.kind === 'spawn' && tab.threadId && tab.spawnId) {
    return <SpawnView tab={tab} threadId={tab.threadId} spawnId={tab.spawnId} />;
  }
  if (tab.kind === 'file' && tab.target) {
    return (
      <div className="flex min-h-0 flex-1 flex-col">
        <MobileTabPageHeader tab={tab} />
        <FileTabContent target={tab.target} dirty={Boolean(tab.dirty)} active={active} />
      </div>
    );
  }
  if (tab.kind === 'diff' && tab.path) {
    return (
      <div className="flex min-h-0 flex-1 flex-col" data-testid="ide-diff">
        <MobileTabPageHeader tab={tab} />
        <SourceControlDiffPage projectId={projectId} path={tab.path} checkout={tabCheckout(tab)} />
      </div>
    );
  }
  if (tab.kind === 'git-history') {
    return (
      <div className="flex min-h-0 flex-1 flex-col" data-testid="ide-git-history">
        <MobileTabPageHeader tab={tab} />
        <SourceControlHistoryPage projectId={projectId} checkout={tabCheckout(tab)} />
      </div>
    );
  }
  if (tab.kind === 'terminal' && tab.terminalSessionId) {
    return (
      <div className="relative flex min-h-0 flex-1 flex-col overflow-hidden">
        <AppBackground variant={background} />
        <div className="relative z-10 flex min-h-0 flex-1 flex-col">
          <MobileTabPageHeader tab={tab} />
          <Suspense fallback={<SurfaceFallback />}>
            <TerminalView projectId={projectId} sessionId={tab.terminalSessionId} />
          </Suspense>
        </div>
      </div>
    );
  }
  if (tab.kind === 'page') {
    return (
      <div className="relative flex min-h-0 flex-1 flex-col overflow-hidden" data-testid="ide-page">
        <AppBackground variant={background} />
        <div className="relative z-10 flex min-h-0 flex-1 flex-col">
          <IdeHome replaceTabId={tab.id} />
        </div>
      </div>
    );
  }
  if (tab.kind === 'preview') {
    return <PreviewTabContent tab={tab} orgId={orgId} />;
  }
  return null;
}
