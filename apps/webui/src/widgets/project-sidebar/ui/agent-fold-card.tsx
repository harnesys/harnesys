import type { ReactNode } from 'react';
import type { Agent } from '@/entities/agent';
import { AgentRecordAvatar } from '@/entities/agent';
import { useOrgTimeZone } from '@/features/switch-org/org-time-zone';
import { threadTime } from '@/shared/lib/format-clock';
import { type RowActivity, RowActivityTrailing } from '../model/row-status';
import { ThreadCardRow } from './thread-card-row';

export function AgentFoldCard({
  agent,
  unitName,
  latestAt,
  activity,
  unread,
  expanded,
  onToggle,
  children,
}: {
  agent: Agent;
  unitName: string | null;
  latestAt: string | null;
  activity: RowActivity | null;
  unread: boolean;
  expanded: boolean;
  onToggle: () => void;
  children: ReactNode;
}) {
  const timeZone = useOrgTimeZone();
  return (
    <div>
      <ThreadCardRow
        leading={
          <span className="relative inline-flex shrink-0">
            <AgentRecordAvatar agent={agent} className="size-7 shrink-0 rounded-lg text-[11px]" />
            {unread ? (
              <span
                title="Unread messages"
                className="absolute -right-0.5 -bottom-0.5 size-2 rounded-full bg-live ring-2 ring-sidebar"
              >
                <span className="sr-only">Unread messages</span>
              </span>
            ) : null}
          </span>
        }
        title={agent.name}
        meta={threadTime(latestAt ?? agent.updatedAt, timeZone)}
        metaRight={<RowActivityTrailing activity={activity} />}
        tags={
          unitName ? (
            <span className="ml-auto shrink-0 rounded-full border px-1.5 text-[10px] text-muted-foreground leading-4">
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
