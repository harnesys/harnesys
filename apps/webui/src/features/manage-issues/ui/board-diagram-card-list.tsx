import type { BoardStatus, IssueRecord } from '@harnesys/studio-shared';
import { SheetDescription, SheetHeader, SheetTitle } from '@/shared/ui/sheet';
import { issueCode } from '../model/board-columns';
import { issueTypeIcon } from '../model/issue-meta';
import { issueReason } from '../model/issue-reasons';
import { IssueReasonBadge } from './board-diagram-reason-badge';

export function BoardDiagramCardList({
  status,
  issues,
  onOpenCard,
}: {
  status: BoardStatus;
  issues: IssueRecord[];
  onOpenCard: (issueId: string) => void;
}) {
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <SheetHeader>
        <SheetTitle>Cards in {status.label}</SheetTitle>
        <SheetDescription>
          {issues.length === 0
            ? 'No cards in this status.'
            : `${issues.length} card${issues.length === 1 ? '' : 's'} — click a card for its reason and next steps.`}
        </SheetDescription>
      </SheetHeader>
      <ul className="flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto px-4 pb-4">
        {issues.map((issue) => (
          <li key={issue.id}>
            <button
              type="button"
              className="w-full cursor-pointer rounded-lg border bg-card p-3 text-left shadow-xs transition-all duration-150 hover:bg-accent/30"
              data-testid={`board-diagram-card-${issue.id}`}
              onClick={() => onOpenCard(issue.id)}
            >
              <span className="flex items-center gap-2">
                <span className="shrink-0 text-muted-foreground">{issueTypeIcon(issue.type)}</span>
                <span className="font-mono text-[10px] text-muted-foreground uppercase">
                  {issueCode(issue.id)}
                </span>
                <span className="ml-auto min-w-0 truncate text-[10px] text-muted-foreground">
                  {issue.assignee?.displayName ?? 'Unassigned'}
                </span>
              </span>
              <span className="wrap-break-word mt-1.5 block font-medium text-foreground text-sm leading-snug">
                {issue.title}
              </span>
              <span className="mt-1.5 flex min-h-5 items-center">
                <IssueReasonBadge reason={issueReason(issue)} />
              </span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}
