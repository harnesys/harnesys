import type { IssueBoardRecord, IssueRecord } from '@harnesys/studio-shared';
import type { ReactNode } from 'react';
import { resolveBoardIcon } from '@/features/manage-issues';
import { entityColorTintClass, entityColorTintStyle } from '@/shared/lib/entity-colors';
import { cn } from '@/shared/lib/utils';
import { type FoldStats, FoldStatsTotal, FoldStatsTrailing } from '../model/row-status';
import { FoldStack } from './fold-stack';
import { SidebarCardRow } from './sidebar-card-row';

export function IssueFoldCard({
  issue,
  board,
  stats,
  unread,
  expanded,
  onToggle,
  children,
}: {
  issue: IssueRecord;
  board: IssueBoardRecord | null;
  stats: FoldStats;
  unread: boolean;
  expanded: boolean;
  onToggle: () => void;
  children: ReactNode;
}) {
  const BoardIcon = resolveBoardIcon(board?.icon ?? null);
  return (
    <div>
      <SidebarCardRow
        leading={
          <FoldStack
            toneClassName={entityColorTintClass(board?.color ?? null)}
            toneStyle={entityColorTintStyle(board?.color ?? null)}
          >
            <span
              className={cn(
                'inline-flex size-7 shrink-0 items-center justify-center rounded-lg',
                entityColorTintClass(board?.color ?? null),
              )}
              style={entityColorTintStyle(board?.color ?? null)}
            >
              <BoardIcon className="size-4" />
            </span>
          </FoldStack>
        }
        title={issue.title}
        titleTone="strong"
        unread={unread && !expanded}
        meta={<FoldStatsTotal stats={stats} />}
        metaRight={<FoldStatsTrailing stats={stats} />}
        tags={
          board ? (
            <span className="shrink-0 rounded-full px-1.5 text-[10px] text-muted-foreground leading-4">
              {board.name}
            </span>
          ) : null
        }
        testId={`all-issue-card-${issue.id}`}
        onClick={onToggle}
      />
      {expanded ? (
        <div className="ml-[12px] border-border/50 border-l pb-1 pl-1">{children}</div>
      ) : null}
    </div>
  );
}
