import { FlaskConicalIcon } from 'lucide-react';
import type { ReactNode } from 'react';
import { type FoldStats, FoldStatsTotal, FoldStatsTrailing } from '../model/row-status';
import { FoldStack } from './fold-stack';
import { SidebarCardRow } from './sidebar-card-row';

export function EvalFoldCard({
  evalBenchId,
  title,
  stats,
  unread,
  expanded,
  onToggle,
  children,
}: {
  evalBenchId: string | null;
  title: string;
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
          <FoldStack toneClassName="bg-teal-500/15 text-teal-600 dark:text-teal-400">
            <span className="relative inline-flex size-7 shrink-0 items-center justify-center rounded-lg bg-teal-500/15 text-teal-600 dark:text-teal-400">
              <FlaskConicalIcon className="size-4" />
            </span>
          </FoldStack>
        }
        title={title}
        titleTone="strong"
        unread={unread && !expanded}
        meta={<FoldStatsTotal stats={stats} />}
        metaRight={<FoldStatsTrailing stats={stats} />}
        testId={`all-eval-card-${evalBenchId ?? 'unknown'}`}
        onClick={onToggle}
      />
      {expanded ? (
        <div className="ml-[12px] border-border/50 border-l pb-1 pl-1">{children}</div>
      ) : null}
    </div>
  );
}
