import type { BoardStatus, IssueLabelRecord, IssueRecord } from '@harnesys/studio-shared';
import { ChevronDownIcon, ChevronRightIcon } from 'lucide-react';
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
  depth = 0,
  hasChildren = false,
  collapsed = false,
  descendantCount = 0,
  onToggleCollapse,
  onOpen,
}: {
  issue: IssueRecord;
  statuses: BoardStatus[];
  labels: IssueLabelRecord[];
  orgId: string;
  depth?: number;
  hasChildren?: boolean;
  collapsed?: boolean;
  descendantCount?: number;
  onToggleCollapse?: () => void;
  onOpen: () => void;
}) {
  const assignee = issue.assignee;
  const status = statusOf(statuses, issue.statusKey);
  const priority = priorityMeta(issue.priority);
  const cardLabels = labels.filter((label) => issue.labels.includes(label.id));
  const visibleLabels = cardLabels.slice(0, 2);
  const hiddenLabelCount = cardLabels.length - visibleLabels.length;
  const sourceDrop = useSourceFileDrop(orgId, issue.id);
  return (
    // biome-ignore lint/a11y/useSemanticElements: card hosts its own action menu button
    <div
      role="button"
      tabIndex={0}
      aria-label={issue.title}
      className={cn(
        'cursor-pointer rounded-lg border bg-background/60 p-3 outline-none transition-colors hover:bg-accent/30 focus-visible:ring-2 focus-visible:ring-ring',
        depth > 0 && 'border-l-2 border-l-border',
        sourceDrop.dropping && 'bg-live/15 ring-1 ring-live ring-inset',
      )}
      style={depth > 0 ? { marginLeft: depth * 14 } : undefined}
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
        {hasChildren && onToggleCollapse ? (
          <button
            type="button"
            aria-label={collapsed ? `Expand ${issue.title}` : `Collapse ${issue.title}`}
            aria-expanded={!collapsed}
            className="mt-0.5 -ml-1 flex size-4 shrink-0 items-center justify-center rounded text-muted-foreground hover:bg-accent hover:text-foreground"
            data-testid={`issue-tree-toggle-${issue.id}`}
            onClick={(event) => {
              event.stopPropagation();
              onToggleCollapse();
            }}
            onKeyDown={(event) => event.stopPropagation()}
          >
            {collapsed ? (
              <ChevronRightIcon className="size-3.5" />
            ) : (
              <ChevronDownIcon className="size-3.5" />
            )}
          </button>
        ) : null}
        <span className="mt-0.5 shrink-0 text-muted-foreground [&>svg]:size-3.5">
          {issueTypeIcon(issue.type)}
        </span>
        <div className="min-w-0 flex-1">
          <p
            className={cn(
              'wrap-break-word text-sm leading-snug',
              hasChildren ? 'font-semibold text-foreground' : 'font-medium text-foreground/90',
            )}
          >
            {issue.title}
          </p>
          <p className="flex items-center gap-1.5 pt-1 font-mono text-[10px] text-muted-foreground">
            {issueCode(issue.id)}
            {collapsed && hasChildren ? (
              <span className="rounded-full bg-muted px-1.5 font-medium font-sans text-muted-foreground">
                +{descendantCount}
              </span>
            ) : null}
          </p>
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
        {visibleLabels.map((label) => (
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
        {hiddenLabelCount > 0 ? (
          <span className="text-[10px] text-muted-foreground">+{hiddenLabelCount}</span>
        ) : null}
      </div>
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
