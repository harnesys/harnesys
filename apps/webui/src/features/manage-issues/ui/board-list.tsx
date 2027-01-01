import type { BoardStatus, IssueLabelRecord, IssueRecord } from '@harnesys/studio-shared';
import {
  ChevronDownIcon,
  ChevronRightIcon,
  ListTreeIcon,
  Maximize2Icon,
  Minimize2Icon,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import { ActorAvatar } from '@/entities/actor';
import { useIsMobile } from '@/shared/lib/use-mobile';
import { cn } from '@/shared/lib/utils';
import { Badge } from '@/shared/ui/badge';
import { Button } from '@/shared/ui/button';
import { issueCode, statusOf } from '../model/board-columns';
import { useIssueDrawerStore } from '../model/issue-drawer.store';
import { buildIssueTree, type IssueTreeRow, visibleIssueTreeRows } from '../model/issue-hierarchy';
import { issueTypeIcon, priorityMeta } from '../model/issue-meta';
import type { IssueSortField } from '../model/issue-view.store';
import { useSourceFileDrop } from '../model/use-source-file-drop';
import { BoardSortPopover } from './board-sort-popover';
import { IssueListCard } from './issue-list-card';
import { IssueRowMenu } from './issue-row-menu';

export function BoardList({
  issues,
  statuses,
  labels,
  orgId,
  sortField,
  sortOrder,
  onToggleSort,
}: {
  issues: IssueRecord[];
  statuses: BoardStatus[];
  labels: IssueLabelRecord[];
  orgId: string;
  sortField: IssueSortField;
  sortOrder: 'asc' | 'desc';
  onToggleSort: (field: IssueSortField) => void;
}) {
  const openDrawer = useIssueDrawerStore((state) => state.openIssue);
  const isMobile = useIsMobile();
  const [collapsed, setCollapsed] = useState<ReadonlySet<string>>(() => new Set());
  const tree = useMemo(() => buildIssueTree(issues), [issues]);
  const rows = useMemo(() => visibleIssueTreeRows(tree, collapsed), [tree, collapsed]);
  const parentIds = useMemo(
    () => tree.filter((row) => row.hasChildren).map((row) => row.issue.id),
    [tree],
  );
  const subtaskCount = useMemo(() => tree.filter((row) => row.depth > 0).length, [tree]);
  const toggleCollapsed = (issueId: string): void => {
    setCollapsed((current) => {
      const next = new Set(current);
      if (next.has(issueId)) {
        next.delete(issueId);
      } else {
        next.add(issueId);
      }
      return next;
    });
  };
  if (isMobile) {
    return (
      <div className="rounded-xl border bg-sidebar/30 p-2" data-testid="issue-list-cards">
        <div className="flex flex-col gap-2">
          {rows.map(({ issue, depth, hasChildren, descendantCount }) => (
            <IssueListCard
              key={issue.id}
              issue={issue}
              statuses={statuses}
              labels={labels}
              orgId={orgId}
              depth={depth}
              hasChildren={hasChildren}
              collapsed={collapsed.has(issue.id)}
              descendantCount={descendantCount}
              onToggleCollapse={() => toggleCollapsed(issue.id)}
              onOpen={() => openDrawer(issue.id)}
            />
          ))}
          {issues.length === 0 ? (
            <div className="flex h-24 items-center justify-center text-muted-foreground text-sm italic">
              No issues found
            </div>
          ) : null}
        </div>
      </div>
    );
  }
  return (
    <div
      className="flex flex-col overflow-hidden rounded-xl border bg-sidebar/20"
      data-testid="issue-list-tree"
    >
      <div className="flex items-center justify-between gap-3 border-b bg-sidebar/40 px-3 py-2">
        <div className="flex items-center gap-2 text-muted-foreground text-xs">
          <ListTreeIcon className="size-3.5" />
          <span>
            {issues.length} {issues.length === 1 ? 'issue' : 'issues'}
          </span>
          {subtaskCount > 0 ? (
            <span className="text-muted-foreground/60">· {subtaskCount} subtasks</span>
          ) : null}
        </div>
        <div className="flex items-center gap-1.5">
          {parentIds.length > 0 ? (
            <>
              <Button
                type="button"
                variant="ghost"
                size="xs"
                className="gap-1 text-muted-foreground text-xs"
                data-testid="issue-tree-expand-all"
                onClick={() => setCollapsed(new Set())}
              >
                <Maximize2Icon className="size-3" />
                Expand
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="xs"
                className="gap-1 text-muted-foreground text-xs"
                data-testid="issue-tree-collapse-all"
                onClick={() => setCollapsed(new Set(parentIds))}
              >
                <Minimize2Icon className="size-3" />
                Collapse
              </Button>
            </>
          ) : null}
          <BoardSortPopover sort={{ field: sortField, order: sortOrder }} onToggle={onToggleSort} />
        </div>
      </div>
      <div className="p-1.5">
        {rows.map((row) => (
          <IssueTreeItem
            key={row.issue.id}
            row={row}
            statuses={statuses}
            labels={labels}
            orgId={orgId}
            collapsed={collapsed.has(row.issue.id)}
            onToggleCollapse={() => toggleCollapsed(row.issue.id)}
            onOpen={() => openDrawer(row.issue.id)}
          />
        ))}
        {issues.length === 0 ? (
          <div className="flex flex-col items-center justify-center gap-2 py-16 text-muted-foreground">
            <ListTreeIcon className="size-6 text-muted-foreground/50" />
            <p className="text-sm">No issues found</p>
          </div>
        ) : null}
      </div>
    </div>
  );
}

function TreeGutter({ row }: { row: IssueTreeRow }) {
  if (row.depth === 0) {
    return null;
  }
  return (
    <span className="flex shrink-0 self-stretch" aria-hidden="true">
      {row.ancestorLines.map((continues, level) => (
        <span key={level} className="relative w-5">
          {continues ? (
            <span className="absolute inset-y-0 left-1/2 w-px -translate-x-1/2 bg-border" />
          ) : null}
        </span>
      ))}
      <span className="relative w-5">
        <span className="absolute top-0 left-1/2 h-1/2 w-px -translate-x-1/2 bg-border" />
        <span className="absolute top-1/2 left-1/2 h-px w-2 bg-border" />
        {row.isLast ? null : (
          <span className="absolute top-1/2 bottom-0 left-1/2 w-px -translate-x-1/2 bg-border" />
        )}
      </span>
    </span>
  );
}

function TreeToggle({
  issue,
  hasChildren,
  collapsed,
  onToggleCollapse,
}: {
  issue: IssueRecord;
  hasChildren: boolean;
  collapsed: boolean;
  onToggleCollapse: () => void;
}) {
  if (!hasChildren) {
    return null;
  }
  return (
    <button
      type="button"
      aria-label={collapsed ? `Expand ${issue.title}` : `Collapse ${issue.title}`}
      aria-expanded={!collapsed}
      className="flex size-5 shrink-0 items-center justify-center rounded text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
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
  );
}

function IssueTreeItem({
  row,
  statuses,
  labels,
  orgId,
  collapsed,
  onToggleCollapse,
  onOpen,
}: {
  row: IssueTreeRow;
  statuses: BoardStatus[];
  labels: IssueLabelRecord[];
  orgId: string;
  collapsed: boolean;
  onToggleCollapse: () => void;
  onOpen: () => void;
}) {
  const { issue, hasChildren, descendantCount } = row;
  const assignee = issue.assignee;
  const status = statusOf(statuses, issue.statusKey);
  const priority = priorityMeta(issue.priority);
  const cardLabels = labels.filter((label) => issue.labels.includes(label.id));
  const visibleLabels = cardLabels.slice(0, 2);
  const hiddenLabelCount = cardLabels.length - visibleLabels.length;
  const sourceDrop = useSourceFileDrop(orgId, issue.id);
  return (
    // biome-ignore lint/a11y/useSemanticElements: row hosts its own toggle and action menu buttons
    <div
      role="button"
      tabIndex={0}
      aria-label={issue.title}
      className={cn(
        'group flex min-h-10 cursor-pointer items-stretch rounded-lg px-2 outline-none transition-colors hover:bg-accent/50 focus-visible:bg-accent/50 focus-visible:ring-1 focus-visible:ring-ring',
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
      <TreeGutter row={row} />
      <span className="flex w-6 shrink-0 items-center justify-center">
        <TreeToggle
          issue={issue}
          hasChildren={hasChildren}
          collapsed={collapsed}
          onToggleCollapse={onToggleCollapse}
        />
      </span>
      <div className="flex min-w-0 flex-1 items-center gap-2 py-1.5">
        <span className="shrink-0 text-muted-foreground [&>svg]:size-3.5">
          {issueTypeIcon(issue.type)}
        </span>
        <span
          className={cn(
            'min-w-0 truncate text-sm',
            hasChildren ? 'font-semibold text-foreground' : 'text-foreground/90',
          )}
          title={issue.title}
        >
          {issue.title}
        </span>
        {collapsed && hasChildren ? (
          <span
            className="shrink-0 rounded-full bg-muted px-1.5 py-0.5 font-medium text-[10px] text-muted-foreground"
            title={`${descendantCount} hidden ${descendantCount === 1 ? 'subtask' : 'subtasks'}`}
          >
            +{descendantCount}
          </span>
        ) : null}
        <span className="hidden shrink-0 font-mono text-[10px] text-muted-foreground/60 lg:inline">
          {issueCode(issue.id)}
        </span>
      </div>
      <div className="flex shrink-0 items-center gap-3 pl-3">
        {visibleLabels.length > 0 || hiddenLabelCount > 0 ? (
          <div className="hidden max-w-[160px] items-center gap-1 overflow-hidden xl:flex">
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
                <span className="max-w-[70px] truncate">{label.title}</span>
              </Badge>
            ))}
            {hiddenLabelCount > 0 ? (
              <span className="shrink-0 text-[10px] text-muted-foreground">
                +{hiddenLabelCount}
              </span>
            ) : null}
          </div>
        ) : null}
        <span className="flex w-32 items-center gap-1.5 text-muted-foreground text-xs">
          <span
            className="size-1.5 shrink-0 rounded-full"
            style={{ backgroundColor: status?.color ?? '#94a3b8' }}
          />
          <span className="truncate">{status?.label ?? issue.statusKey}</span>
        </span>
        <span className="flex w-16 items-center gap-1.5 text-muted-foreground text-xs">
          <span className={cn('size-1.5 shrink-0 rounded-full', priority.dot)} />
          {priority.label}
        </span>
        <span className="hidden w-28 items-center gap-1.5 lg:flex">
          {assignee ? (
            <>
              <ActorAvatar actor={assignee} size="xs" />
              <span className="min-w-0 truncate text-muted-foreground text-xs">
                {assignee.displayName}
              </span>
            </>
          ) : (
            <span className="text-muted-foreground/50 text-xs italic">Unassigned</span>
          )}
        </span>
        <IssueRowMenu issue={issue} orgId={orgId} />
      </div>
    </div>
  );
}
