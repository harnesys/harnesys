import type { BoardStatus, IssueLabelRecord, IssueRecord } from '@harnesys/studio-shared';
import { ActorAvatar } from '@/entities/actor';
import { cn } from '@/shared/lib/utils';
import { Badge } from '@/shared/ui/badge';
import { issueCode, statusOf } from '../model/board-columns';
import { issueTypeIcon, priorityMeta } from '../model/issue-meta';
import { useSourceFileDrop } from '../model/use-source-file-drop';
import { IssueRowMenu } from './issue-row-menu';

export function IssueListCard({
  issue,
  statuses,
  labels,
  orgId,
  onOpen,
}: {
  issue: IssueRecord;
  statuses: BoardStatus[];
  labels: IssueLabelRecord[];
  orgId: string;
  onOpen: () => void;
}) {
  const assignee = issue.assignee;
  const status = statusOf(statuses, issue.statusKey);
  const priority = priorityMeta(issue.priority);
  const cardLabels = labels.filter((label) => issue.labels.includes(label.id));
  const sourceDrop = useSourceFileDrop(orgId, issue.id);
  return (
    // biome-ignore lint/a11y/useSemanticElements: card hosts its own action menu button
    <div
      role="button"
      tabIndex={0}
      aria-label={issue.title}
      className={cn(
        'cursor-pointer rounded-lg border bg-background/60 p-3 outline-none transition-colors hover:bg-accent/30 focus-visible:ring-2 focus-visible:ring-ring',
        sourceDrop.dropping && 'bg-live/15 ring-1 ring-live ring-inset',
      )}
      data-testid={`issue-row-${issue.id}`}
      onDragOver={sourceDrop.onDragOver}
      onDragLeave={sourceDrop.onDragLeave}
      onDrop={sourceDrop.onDrop}
      onClick={onOpen}
      onKeyDown={(event) => {
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault();
          onOpen();
        }
      }}
    >
      <div className="flex items-start gap-2">
        <span className="mt-0.5 shrink-0 text-muted-foreground [&>svg]:size-3.5">
          {issueTypeIcon(issue.type)}
        </span>
        <div className="min-w-0 flex-1">
          <p className="wrap-break-word font-medium text-sm leading-snug">{issue.title}</p>
          <p className="pt-1 font-mono text-[10px] text-muted-foreground">{issueCode(issue.id)}</p>
        </div>
        <div className="shrink-0">
          <IssueRowMenu issue={issue} orgId={orgId} />
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-1.5 pt-2.5">
        <Badge variant="outline" className="w-fit gap-1.5 border-none text-[10px] capitalize">
          <span
            className="size-1.5 rounded-full"
            style={{ backgroundColor: status?.color ?? '#94a3b8' }}
          />
          {status?.label ?? issue.statusKey}
        </Badge>
        <Badge variant="outline" className="w-fit gap-1.5 border-none text-[10px]">
          <span className={cn('size-1.5 rounded-full', priority.dot)} />
          {priority.label}
        </Badge>
        <span className="text-muted-foreground text-xs capitalize">{issue.type}</span>
      </div>
      {cardLabels.length > 0 ? (
        <div className="flex flex-wrap gap-1 pt-2">
          {cardLabels.map((label) => (
            <Badge
              key={label.id}
              className="inline-flex shrink-0 select-none items-center gap-1 rounded-md border px-1.5 py-0.5 font-medium text-[9px]"
              style={{
                backgroundColor: `${label.color}1f`,
                borderColor: `${label.color}33`,
                color: label.color,
              }}
            >
              <span
                className="size-1 shrink-0 rounded-full"
                style={{ backgroundColor: label.color }}
              />
              {label.title}
            </Badge>
          ))}
        </div>
      ) : null}
      <div className="flex items-center gap-2 pt-2.5 text-muted-foreground text-xs">
        {assignee ? (
          <>
            <ActorAvatar actor={assignee} size="xs" />
            <span className="min-w-0 truncate">{assignee.displayName}</span>
          </>
        ) : (
          <span className="text-muted-foreground/60 italic">Unassigned</span>
        )}
      </div>
    </div>
  );
}
