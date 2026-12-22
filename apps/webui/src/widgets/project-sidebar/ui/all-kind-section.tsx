import type { IssueBoardRecord, IssueRecord } from '@harnesys/studio-shared';
import type { ReactNode } from 'react';
import type { Agent } from '@/entities/agent';
import type { Department } from '@/entities/department';
import type { Thread } from '@/entities/thread';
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
import { EvalFoldCard } from './eval-fold-card';
import { IssueFoldCard } from './issue-fold-card';
import { IssueThreadsFilterMenu } from './issue-threads-filter-menu';
import { KindDisplayMenu } from './kind-display-menu';
import { SidebarGroupHeader } from './sidebar-group-header';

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
  boards,
  expandedAgents,
  expandedIssues,
  onToggleAgent,
  onToggleIssue,
  activityOf,
  scope = 'active',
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
  boards?: readonly IssueBoardRecord[];
  expandedAgents: readonly string[];
  expandedIssues: readonly string[];
  onToggleAgent: (key: string) => void;
  onToggleIssue: (key: string) => void;
  activityOf: (thread: Thread) => RowActivity | null;
  scope?: 'active' | 'archived';
}) {
  const scopePrefix = scope === 'archived' ? 'archived:' : '';
  const Icon = ALL_KIND_ICONS[group.kind];
  const hasUnread = group.threads.some((thread) => thread.unread && thread.mutedAt == null);
  let content: ReactNode;
  if (collapsed) {
    content = null;
  } else if (group.evalGroups.length > 0) {
    content = group.evalGroups.map((evalGroup) => {
      const key = `${scopePrefix}${group.kind}:${evalGroup.evalBenchId ?? evalGroup.evalBenchTitle ?? 'unknown'}`;
      return (
        <EvalFoldCard
          key={key}
          evalBenchId={evalGroup.evalBenchId}
          title={evalGroup.evalBenchTitle ?? 'Eval'}
          stats={foldStats(evalGroup.threads.map(activityOf))}
          unread={evalGroup.threads.some((thread) => thread.unread && thread.mutedAt == null)}
          expanded={expandedAgents.includes(key)}
          onToggle={() => onToggleAgent(key)}
        >
          {evalGroup.threads.map((thread) => renderRow(thread, { showAgentName: true }))}
        </EvalFoldCard>
      );
    });
  } else if (group.issueGroups.length > 0) {
    content = group.issueGroups.map((issueGroup) => {
      const issue = issueGroup.issueId ? issueById.get(issueGroup.issueId) : undefined;
      if (!issueGroup.issueId || !issue) {
        return issueGroup.threads.map((thread) => renderRow(thread));
      }
      const key = `${scopePrefix}${group.kind}:${issue.id}`;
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
      const key = `${scopePrefix}${group.kind}:${agent.id}`;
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
    <div className="flex min-w-0 flex-col gap-0.5" data-testid={`all-kind-${group.kind}`}>
      <SidebarGroupHeader
        expanded={!collapsed}
        onToggle={onToggle}
        icon={<Icon />}
        label={ALL_KIND_LABELS[group.kind]}
        count={group.threads.length}
        unread={hasUnread && collapsed}
        toggleTestId={`all-kind-toggle-${group.kind}`}
        actions={
          <>
            {group.kind === 'issues' ? (
              <IssueThreadsFilterMenu
                allowCurrentBoard={false}
                boards={boards}
                testId="issues-kind-filter"
              />
            ) : null}
            {isFoldableThreadKind(group.kind) ? (
              <KindDisplayMenu kind={group.kind} scope={scope} />
            ) : null}
          </>
        }
      />
      {content}
    </div>
  );
}
