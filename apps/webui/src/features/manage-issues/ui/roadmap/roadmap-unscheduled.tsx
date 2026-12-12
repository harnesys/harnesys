import type { BoardStatus, IssueRecord } from '@harnesys/studio-shared';
import { ChevronRightIcon } from 'lucide-react';
import { useRef, useState } from 'react';
import { cn } from '@/shared/lib/utils';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/shared/ui/collapsible';
import { issueCode, issueIsClosed } from '../../model/board-columns';
import { useIssueDrawerStore } from '../../model/issue-drawer.store';
import { priorityMeta } from '../../model/issue-meta';
import { issueSpan } from '../../model/roadmap-time';

export function unscheduledIssues(
  issues: IssueRecord[],
  statuses: BoardStatus[],
  hiddenStatuses: string[],
  showFinished: boolean,
  timeZone: string,
): IssueRecord[] {
  return issues
    .filter(
      (issue) =>
        issueSpan(issue, timeZone) === null &&
        issue.archivedAt === null &&
        !hiddenStatuses.includes(issue.statusKey) &&
        (showFinished || !issueIsClosed(issue, statuses)),
    )
    .sort((left, right) => left.priority - right.priority || left.title.localeCompare(right.title));
}

export function RoadmapUnscheduled({ issues }: { issues: IssueRecord[] }) {
  const [open, setOpen] = useState(true);
  const suppressClickRef = useRef(false);
  if (issues.length === 0) {
    return null;
  }
  const openIssue = (issueId: string): void => {
    if (suppressClickRef.current) {
      suppressClickRef.current = false;
      return;
    }
    useIssueDrawerStore.getState().openIssue(issueId);
  };
  return (
    <Collapsible
      open={open}
      onOpenChange={setOpen}
      className="shrink-0 border-t bg-background/60"
      data-testid="roadmap-unscheduled"
    >
      <CollapsibleTrigger
        className="flex w-full items-center gap-1.5 px-3 py-1.5 text-left font-medium text-xs transition-colors hover:bg-accent/20"
        data-testid="roadmap-unscheduled-toggle"
      >
        <ChevronRightIcon
          className={cn('size-3.5 shrink-0 transition-transform', open && 'rotate-90')}
        />
        Unscheduled ({issues.length})
      </CollapsibleTrigger>
      <CollapsibleContent>
        <div className="px-3 pb-2">
          <p className="mb-1.5 text-[10px] text-muted-foreground">
            Drag a card onto the timeline to schedule it.
          </p>
          <div className="flex max-h-24 flex-wrap gap-1.5 overflow-y-auto">
            {issues.map((issue) => {
              const priority = priorityMeta(issue.priority);
              return (
                <button
                  key={issue.id}
                  type="button"
                  draggable
                  data-testid={`roadmap-unscheduled-${issue.id}`}
                  title={`${issueCode(issue.id)} · ${issue.title}`}
                  className="flex max-w-56 cursor-grab items-center gap-1.5 rounded-md border bg-card px-2 py-1 text-left text-[11px] shadow-xs transition-colors hover:bg-accent/30 active:cursor-grabbing"
                  onPointerDown={() => {
                    suppressClickRef.current = false;
                  }}
                  onDragStart={(event) => {
                    suppressClickRef.current = true;
                    event.dataTransfer.setData('text/plain', `issue:${issue.id}`);
                    event.dataTransfer.effectAllowed = 'move';
                  }}
                  onDragEnd={(event) => {
                    event.dataTransfer.clearData();
                  }}
                  onClick={() => openIssue(issue.id)}
                >
                  <span className={cn('size-1.5 shrink-0 rounded-full', priority.dot)} />
                  <span className="truncate font-medium">{issue.title}</span>
                </button>
              );
            })}
          </div>
        </div>
      </CollapsibleContent>
    </Collapsible>
  );
}
