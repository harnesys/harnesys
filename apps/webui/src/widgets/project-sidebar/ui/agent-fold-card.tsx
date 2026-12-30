import type { ReactNode } from 'react';
import type { Agent } from '@/entities/agent';
import { AgentRecordAvatar } from '@/entities/agent';
import { type FoldStats, FoldStatsTotal, FoldStatsTrailing } from '../model/row-status';
import { SidebarCardRow } from './sidebar-card-row';

export function AgentFoldCard({
  agent,
  unitName,
  stats,
  unread,
  expanded,
  onToggle,
  children,
}: {
  agent: Agent;
  unitName: string | null;
  stats: FoldStats;
  unread: boolean;
  expanded: boolean;
  onToggle: () => void;
  children: ReactNode;
}) {
  return (
    <div>
      <SidebarCardRow
        leading={
          <AgentRecordAvatar agent={agent} className="size-7 shrink-0 rounded-lg text-[11px]" />
        }
        title={agent.name}
        titleTone="strong"
        unread={unread && !expanded}
        meta={<FoldStatsTotal stats={stats} />}
        metaRight={<FoldStatsTrailing stats={stats} />}
        tags={
          unitName ? (
            <span className="shrink-0 rounded-full px-1.5 text-[10px] text-muted-foreground leading-4">
              {unitName}
            </span>
          ) : null
        }
        testId={`all-agent-card-${agent.id}`}
        onClick={onToggle}
      />
      {expanded ? (
        <div className="ml-[12px] border-border/50 border-l pb-1 pl-1">{children}</div>
      ) : null}
    </div>
  );
}
