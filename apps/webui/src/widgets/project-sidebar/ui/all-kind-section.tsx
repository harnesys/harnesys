import type { IssueBoardRecord, IssueRecord } from '@harnesys/studio-shared';
import { ChevronRightIcon } from 'lucide-react';
import type { ReactNode } from 'react';
import type { Agent } from '@/entities/agent';
import type { Department } from '@/entities/department';
import type { Thread } from '@/entities/thread';
import { cn } from '@/shared/lib/utils';
import {
  ALL_KIND_LABELS,
  type AllKindGroup,
  isFoldableThreadKind,
  type ThreadsDisplayMode,
} from '../model/all-threads-view';
import { foldStats, type RowActivity } from '../model/row-status';
import { AgentFoldCard } from './agent-fold-card';
import { ALL_KIND_ICONS } from './all-kind-meta';
import type { ConversationRowOptions } from './conversations-row';
import { IssueFoldCard } from './issue-fold-card';
import { IssueThreadsFilterMenu } from './issue-threads-filter-menu';
import { KindDisplayMenu } from './kind-display-menu';
import { UnreadDot } from './unread-dot';

export function AllKindSection({
  group,
  collapsed,
  mode,
  onToggle,
  renderRow,
  agentById,
  departmentById,
  issueById,
  boardById,
  expandedAgents,
  expandedIssues,
  onToggleAgent,
  onToggleIssue,
  activityOf,
}: {
  group: AllKindGroup;
  collapsed: boolean;
  mode: ThreadsDisplayMode;
  onToggle: () => void;
  renderRow: (thread: Thread, options?: ConversationRowOptions) => ReactNode;
  agentById: ReadonlyMap<string, Agent>;
  departmentById: ReadonlyMap<string, Department>;
  issueById: ReadonlyMap<string, IssueRecord>;
  boardById: ReadonlyMap<string, IssueBoardRecord>;
  expandedAgents: readonly string[];
  expandedIssues: readonly string[];
  onToggleAgent: (key: string) => void;
  onToggleIssue: (key: string) => void;
  activityOf: (thread: Thread) => RowActivity | null;
}) {
  const Icon = ALL_KIND_ICONS[group.kind];
  const hasUnread = group.threads.some((thread) => thread.unread && thread.mutedAt == null);
  let content: ReactNode;
  if (collapsed) {
    content = null;
  } else if (group.issueGroups.length > 0) {
    content = group.issueGroups.map((issueGroup) => {
      const issue = issueGroup.issueId ? issueById.get(issueGroup.issueId) : undefined;
      if (!issueGroup.issueId || !issue) {
        return issueGroup.threads.map((thread) => renderRow(thread));
      }
      const key = `${group.kind}:${issue.id}`;
      return (
        <IssueFoldCard
          key={key}
          issue={issue}
          board={boardById.get(issue.boardId) ?? null}
          stats={foldStats(issueGroup.threads.map(activityOf))}
          unread={issueGroup.threads.some((thread) => thread.unread && thread.mutedAt == null)}
          expanded={expandedIssues.includes(key)}
          onToggle={() => onToggleIssue(key)}
        >
          {issueGroup.threads.map((thread) => renderRow(thread, { dimmedAvatar: true }))}
        </IssueFoldCard>
      );
    });
  } else if (mode === 'flat' || group.agentGroups.length === 0) {
    content = group.threads.map((thread) => renderRow(thread, { showAgentName: true }));
  } else {
    content = group.agentGroups.map((agentGroup) => {
      if (!agentGroup.agentId) {
        return agentGroup.threads.map((thread) => renderRow(thread));
      }
      const agent = agentById.get(agentGroup.agentId);
      if (!agent) {
        return agentGroup.threads.map((thread) => renderRow(thread));
      }
      const key = `${group.kind}:${agent.id}`;
      return (
        <AgentFoldCard
          key={key}
          agent={agent}
          unitName={
            agent.departmentId ? (departmentById.get(agent.departmentId)?.name ?? null) : null
          }
          stats={foldStats(agentGroup.threads.map(activityOf))}
          unread={agentGroup.threads.some((thread) => thread.unread && thread.mutedAt == null)}
          expanded={expandedAgents.includes(key)}
          onToggle={() => onToggleAgent(key)}
        >
          {agentGroup.threads.map((thread) => renderRow(thread, { dimmedAvatar: true }))}
        </AgentFoldCard>
      );
    });
  }
  return (
    <div data-testid={`all-kind-${group.kind}`}>
      <div className="flex items-center gap-0.5 rounded-md pr-1 text-sidebar-foreground/60 transition-colors hover:bg-sidebar-accent/70 hover:text-sidebar-accent-foreground">
        <button
          type="button"
          className="flex min-w-0 flex-1 items-center gap-1.5 rounded-md px-2 py-1 text-left"
          aria-expanded={!collapsed}
          data-testid={`all-kind-toggle-${group.kind}`}
          onClick={onToggle}
        >
          <ChevronRightIcon
            className={cn(
              'size-3.5 shrink-0 text-muted-foreground transition-transform',
              !collapsed && 'rotate-90',
            )}
          />
          <Icon className="size-3.5 shrink-0 text-muted-foreground" />
          <span className="min-w-0 truncate font-semibold text-[11px]">
            {ALL_KIND_LABELS[group.kind]}
          </span>
          {hasUnread && collapsed ? <UnreadDot /> : null}
          <span className="font-mono text-[10px] text-muted-foreground/70">
            {group.threads.length}
          </span>
        </button>
        {group.kind === 'issues' ? (
          <IssueThreadsFilterMenu allowCurrentBoard={false} testId="issues-kind-filter" />
        ) : null}
        {isFoldableThreadKind(group.kind) ? <KindDisplayMenu kind={group.kind} /> : null}
      </div>
      {content}
    </div>
  );
}
