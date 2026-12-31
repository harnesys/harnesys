import { isTerminalWorkflowRunStatus } from '@harnesys/contracts';
import { useQuery } from '@tanstack/react-query';
import {
  CirclePlayIcon,
  FileDiffIcon,
  FileIcon,
  FlaskConicalIcon,
  GlobeIcon,
  HistoryIcon,
  LayoutDashboardIcon,
  MessageSquareIcon,
  RssIcon,
  SquareTerminalIcon,
  WorkflowIcon,
} from 'lucide-react';
import { AgentRecordAvatar, useAgentStore } from '@/entities/agent';
import { useIssueBoardStore } from '@/entities/issue';
import { useThreadStore } from '@/entities/thread';
import { dashboardsListQuery } from '@/features/dashboards/dashboards-queries';
import { useOrgTerminals } from '@/features/desk';
import { feedsQuery } from '@/features/feeds/feeds-queries';
import { resolveFeedIcon } from '@/features/feeds/model/feed-icons';
import { type IdeTab, isValidPreviewPort } from '@/features/ide';
import { useAutomationById } from '@/features/manage-automations';
import { resolveBoardIcon } from '@/features/manage-issues';
import { useRunPhase } from '@/features/send-message';
import { automationKindsQuery } from '@/shared/api/automations';
import { evalBenchesQuery } from '@/shared/api/eval-bench';
import { workflowQuery, workflowRunsQuery } from '@/shared/api/workflows';
import { useOrgId } from '@/shared/config/location';
import { entityColorTintClass, entityColorTintStyle } from '@/shared/lib/entity-colors';
import { cn } from '@/shared/lib/utils';
import { IconRef } from '@/shared/ui/icon';
import { FileTypeIcon } from '@/shared/ui/icons';

function fileBaseName(path: string): string {
  const parts = path.split('/');
  return parts[parts.length - 1] || path;
}
export function TabIcon({ tab }: { tab: IdeTab }) {
  if (tab.kind === 'file' && tab.path) {
    return <FileTypeIcon name={tab.path} size="xs" className="opacity-70" />;
  }
  if (tab.kind === 'thread' && tab.threadId) {
    return <ThreadTabIcon threadId={tab.threadId} />;
  }
  if (tab.kind === 'spawn') {
    return <WorkflowIcon className="size-3.5 shrink-0 opacity-70" />;
  }
  if (tab.kind === 'diff') {
    return <FileDiffIcon className="size-3.5 shrink-0 opacity-70" />;
  }
  if (tab.kind === 'board') {
    return <BoardTabIcon boardId={tab.boardId ?? ''} />;
  }
  if (tab.kind === 'dashboard') {
    return <LayoutDashboardIcon className="size-3.5 shrink-0 opacity-70" />;
  }
  if (tab.kind === 'feed') {
    return <FeedTabIcon feedId={tab.feedId ?? ''} />;
  }
  if (tab.kind === 'automation' && tab.automationId) {
    return <AutomationTabIcon automationId={tab.automationId} />;
  }
  if (tab.kind === 'eval') {
    return <FlaskConicalIcon className="size-3.5 shrink-0 opacity-70" />;
  }
  if (tab.kind === 'workflow' && tab.workflowId) {
    return tab.workflowRunId ? (
      <CirclePlayIcon className="size-3.5 shrink-0 opacity-70" />
    ) : (
      <WorkflowIcon className="size-3.5 shrink-0 opacity-70" />
    );
  }
  if (tab.kind === 'workflows') {
    return <WorkflowIcon className="size-3.5 shrink-0 opacity-70" />;
  }
  if (tab.kind === 'terminal') {
    return <SquareTerminalIcon className="size-3.5 shrink-0 opacity-70" />;
  }
  if (tab.kind === 'preview') {
    return <GlobeIcon className="size-3.5 shrink-0 opacity-70" />;
  }
  if (tab.kind === 'git-history') {
    return <HistoryIcon className="size-3.5 shrink-0 opacity-70" />;
  }
  return <FileIcon className="size-3.5 shrink-0 opacity-70" />;
}
export function TabActivityDot({ tab }: { tab: IdeTab }) {
  if (tab.kind === 'thread' && tab.threadId) {
    return <ThreadRunningDot threadId={tab.threadId} />;
  }
  if (tab.kind === 'workflow' && tab.workflowId) {
    return <WorkflowTabRunningDot workflowId={tab.workflowId} />;
  }
  return null;
}
function AutomationTabIcon({ automationId }: { automationId: string }) {
  const orgId = useOrgId() ?? '';
  const { automation } = useAutomationById(orgId, automationId);
  const kinds = useQuery({
    ...automationKindsQuery(orgId),
    enabled: Boolean(orgId && automation),
    staleTime: 30_000,
  });
  const kind = automation
    ? kinds.data?.find(
        (item) =>
          `${item.integrationId}:${item.kind}` === `${automation.integrationId}:${automation.kind}`,
      )
    : undefined;
  return (
    <span
      className={cn(
        'flex size-4 shrink-0 items-center justify-center rounded-[4px]',
        entityColorTintClass(kind?.color || null),
      )}
      style={entityColorTintStyle(kind?.color || null)}
    >
      <IconRef icon={kind?.icon ?? 'zap'} className="size-3" />
    </span>
  );
}
function BoardTabIcon({ boardId }: { boardId: string }) {
  const board = useIssueBoardStore((state) => (boardId ? state.boardById(boardId) : undefined));
  const Icon = resolveBoardIcon(board?.icon ?? 'square-kanban');
  return (
    <span
      className={cn(
        'flex size-4 shrink-0 items-center justify-center rounded-[4px]',
        entityColorTintClass(board?.color ?? null),
      )}
    >
      <Icon className="size-3" />
    </span>
  );
}
function FeedTabIcon({ feedId }: { feedId: string }) {
  const orgId = useOrgId() ?? '';
  const enabled = feedId.length > 0 && orgId.length > 0;
  const list = useQuery({ ...feedsQuery(orgId), enabled, staleTime: 30_000 });
  const feed = list.data?.find((item) => item.id === feedId);
  if (!feed) {
    return <RssIcon className="size-3.5 shrink-0 opacity-70" />;
  }
  const Icon = resolveFeedIcon(feed.icon);
  return (
    <span
      className={cn(
        'flex size-4 shrink-0 items-center justify-center rounded-[4px]',
        entityColorTintClass(feed.color),
      )}
      style={entityColorTintStyle(feed.color)}
    >
      <Icon className="size-3" />
    </span>
  );
}
function ThreadTabIcon({ threadId }: { threadId: string }) {
  const thread = useThreadStore((state) => state.items.find((item) => item.id === threadId));
  const agent = useAgentStore((state) =>
    thread ? state.items.find((item) => item.id === thread.agentId) : undefined,
  );
  if (agent) {
    return <AgentRecordAvatar agent={agent} title={agent.name} />;
  }
  return <MessageSquareIcon className="size-3.5 shrink-0 opacity-70" />;
}
function workflowRunActivityTone(status: string): string {
  if (status === 'running') {
    return 'bg-live animate-pulse';
  }
  if (status === 'waiting' || status === 'waiting_capacity' || status === 'paused') {
    return 'bg-status-warn';
  }
  return 'bg-status-info';
}

function WorkflowTabRunningDot({ workflowId }: { workflowId: string }) {
  const orgId = useOrgId() ?? '';
  const enabled = orgId.length > 0 && workflowId.length > 0;
  const query = useQuery({
    ...workflowRunsQuery(orgId, { workflowId, limit: 20 }),
    enabled,
    staleTime: 15_000,
  });
  if (!enabled) {
    return null;
  }
  const active = (query.data ?? []).find((run) => !isTerminalWorkflowRunStatus(run.status));
  if (active === undefined) {
    return null;
  }
  const tone = workflowRunActivityTone(active.status);
  return (
    <span
      data-testid={`tab-workflow-activity-${workflowId}`}
      data-run-status={active.status}
      title={`Workflow run is ${active.status}`}
      aria-label={`Workflow run is ${active.status}`}
      role="img"
      className={`inline-flex size-1.5 shrink-0 rounded-full ${tone}`}
    />
  );
}
export function ThreadRunningDot({ threadId }: { threadId: string }) {
  const phase = useRunPhase(threadId);
  if (phase !== 'live' && phase !== 'queued') {
    return null;
  }
  return (
    <span
      data-testid={`tab-running-dot-${threadId}`}
      title={phase === 'queued' ? 'Run is queued' : 'Agent is working'}
      className="relative inline-flex size-1.5 shrink-0 animate-pulse rounded-full bg-live"
    />
  );
}
export function useTabLabel(tab: IdeTab): string {
  const title = useThreadStore((state) =>
    tab.kind === 'thread' && tab.threadId
      ? (state.items.find((item) => item.id === tab.threadId)?.title ?? null)
      : null,
  );
  const boardName = useIssueBoardStore((state) =>
    tab.kind === 'board' && tab.boardId ? (state.boardById(tab.boardId)?.name ?? null) : null,
  );
  const dashboardName = useDashboardTabName(tab);
  const feedName = useFeedTabName(tab);
  const evalName = useEvalTabName(tab);
  const automationName = useAutomationTabName(tab);
  const workflowName = useWorkflowTabName(tab);
  const agent = useAgentStore((state) =>
    tab.kind === 'spawn' && tab.agentId ? (state.byId(tab.agentId) ?? undefined) : undefined,
  );
  const spawnAgent = useAgentStore((state) =>
    tab.kind === 'spawn' && tab.spawnAgentId
      ? (state.byId(tab.spawnAgentId) ?? undefined)
      : undefined,
  );
  const terminals = useOrgTerminals();
  if (tab.kind === 'file' && tab.path) {
    return tab.worktreeBranch
      ? `${fileBaseName(tab.path)} · ${tab.worktreeBranch}`
      : fileBaseName(tab.path);
  }
  if (tab.kind === 'diff' && tab.path) {
    return fileBaseName(tab.path);
  }
  if (tab.kind === 'thread') {
    return title || 'Thread';
  }
  if (tab.kind === 'board' && tab.boardId) {
    return boardName ?? 'Board';
  }
  if (tab.kind === 'dashboard' && tab.dashboardId) {
    return dashboardName ?? 'Dashboard';
  }
  if (tab.kind === 'feed' && tab.feedId) {
    return feedName ?? 'Feed';
  }
  if (tab.kind === 'automation') {
    return automationName ?? 'Automation';
  }
  if (tab.kind === 'eval' && tab.benchId) {
    return evalName ?? 'Eval';
  }
  if (tab.kind === 'workflows') {
    return 'Workflows';
  }
  if (tab.kind === 'workflow' && tab.workflowId) {
    if (tab.workflowRunId) {
      return `${workflowName ?? 'Workflow'} · run`;
    }
    return workflowName ?? 'Workflow';
  }
  if (tab.kind === 'spawn') {
    const parentName = agent?.name;
    const spawnName = spawnAgent?.name;
    if (spawnName) {
      return `Subagent · ${spawnName}`;
    }
    return parentName ? `Subagent · ${parentName}` : 'Subagent';
  }
  if (tab.kind === 'terminal') {
    const session = terminals.find((item) => item.id === tab.terminalSessionId);
    return session?.title ?? 'Terminal';
  }
  if (tab.kind === 'page') {
    return 'New page';
  }
  if (tab.kind === 'preview') {
    return previewTabLabel(tab);
  }
  if (tab.kind === 'git-history') {
    return 'Git History';
  }
  return tab.kind;
}

function previewTabLabel(tab: IdeTab): string {
  const previewTitle = tab.previewTitle?.trim();
  if (previewTitle) {
    return previewTitle;
  }
  if (tab.previewPath && tab.previewPath !== '/') {
    return tab.previewPath;
  }
  return isValidPreviewPort(tab.previewPort) ? `Preview :${tab.previewPort}` : 'Preview';
}

function useDashboardTabName(tab: IdeTab): string | null {
  const orgId = useOrgId() ?? '';
  const enabled = tab.kind === 'dashboard' && orgId !== '';
  const list = useQuery({ ...dashboardsListQuery(orgId), enabled, staleTime: 30_000 });
  if (tab.kind !== 'dashboard' || !tab.dashboardId) {
    return null;
  }
  return list.data?.find((item) => item.id === tab.dashboardId)?.name ?? null;
}

function useFeedTabName(tab: IdeTab): string | null {
  const orgId = useOrgId() ?? '';
  const enabled = tab.kind === 'feed' && orgId !== '';
  const list = useQuery({ ...feedsQuery(orgId), enabled, staleTime: 30_000 });
  if (tab.kind !== 'feed' || !tab.feedId) {
    return null;
  }
  return list.data?.find((item) => item.id === tab.feedId)?.name ?? null;
}

function useEvalTabName(tab: IdeTab): string | null {
  const orgId = useOrgId() ?? '';
  const enabled = tab.kind === 'eval' && orgId !== '';
  const list = useQuery({ ...evalBenchesQuery(orgId), enabled, staleTime: 30_000 });
  if (tab.kind !== 'eval' || !tab.benchId) {
    return null;
  }
  return list.data?.items.find((item) => item.id === tab.benchId)?.title ?? null;
}

function useAutomationTabName(tab: IdeTab): string | null {
  const orgId = useOrgId() ?? '';
  const automationId = tab.kind === 'automation' ? (tab.automationId ?? '') : '';
  const { automation } = useAutomationById(orgId, automationId);
  return automation?.label ?? null;
}

function useWorkflowTabName(tab: IdeTab): string | null {
  const orgId = useOrgId() ?? '';
  const workflowId = tab.kind === 'workflow' ? (tab.workflowId ?? '') : '';
  const enabled = workflowId.length > 0 && orgId.length > 0;
  const query = useQuery({ ...workflowQuery(orgId, workflowId), enabled, staleTime: 30_000 });
  return query.data?.name ?? null;
}
