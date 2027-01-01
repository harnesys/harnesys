import {
  ChartGanttIcon,
  FilterIcon,
  KanbanIcon,
  ListIcon,
  type LucideIcon,
  NetworkIcon,
  PlusIcon,
  WorkflowIcon,
} from 'lucide-react';
import { type ReactNode, useState } from 'react';
import { cn } from '@/shared/lib/utils';
import { Button } from '@/shared/ui/button';
import type { PageHeaderSegmented } from '@/shared/ui/page-header';
import { Popover, PopoverContent, PopoverTrigger } from '@/shared/ui/popover';
import type { IssueViewMode } from '../model/issue-view.store';

interface BoardViewTab {
  value: IssueViewMode;
  label: string;
  title: string;
  testId: string;
  icon: LucideIcon;
}

export const BOARD_VIEW_TABS: readonly BoardViewTab[] = [
  {
    value: 'kanban',
    label: 'Board',
    title: 'Board',
    testId: 'issue-view-kanban',
    icon: KanbanIcon,
  },
  {
    value: 'list',
    label: 'List',
    title: 'List',
    testId: 'issue-view-list',
    icon: ListIcon,
  },
  {
    value: 'diagram',
    label: 'Dependency graph',
    title: 'Dependency graph — cards, blockers and relations',
    testId: 'issue-view-diagram',
    icon: NetworkIcon,
  },
  {
    value: 'flow',
    label: 'Automation flow',
    title: 'Automation flow — columns, settle edges, rules and warnings',
    testId: 'issue-view-flow',
    icon: WorkflowIcon,
  },
  {
    value: 'roadmap',
    label: 'Roadmap',
    title: 'Roadmap — schedule, duration and deadlines',
    testId: 'issue-view-roadmap',
    icon: ChartGanttIcon,
  },
];

export function boardViewSegment(
  value: IssueViewMode,
  onChange: (value: IssueViewMode) => void,
): PageHeaderSegmented {
  return {
    id: 'board-view',
    ariaLabel: 'Board view',
    value,
    onChange: (next) => {
      const tab = BOARD_VIEW_TABS.find((item) => item.value === next);
      if (tab) {
        onChange(tab.value);
      }
    },
    options: BOARD_VIEW_TABS.map((tab) => ({
      value: tab.value,
      label: tab.label,
      iconOnly: true,
      title: tab.title,
      icon: <tab.icon className="size-4" />,
      testId: tab.testId,
    })),
  };
}

export function BoardViewTabs({
  value,
  onChange,
}: {
  value: IssueViewMode;
  onChange: (value: IssueViewMode) => void;
}) {
  return (
    <div
      role="tablist"
      aria-label="Board view"
      className="flex items-center gap-0.5"
      data-testid="board-view-tabs"
    >
      {BOARD_VIEW_TABS.map((tab) => {
        const Icon = tab.icon;
        const active = tab.value === value;
        return (
          <Button
            key={tab.value}
            type="button"
            role="tab"
            aria-selected={active}
            aria-label={tab.title}
            title={tab.title}
            variant="ghost"
            size="icon-sm"
            data-testid={tab.testId}
            className={cn('text-muted-foreground', active && 'bg-muted text-foreground')}
            onClick={() => onChange(tab.value)}
          >
            <Icon className="size-4" />
          </Button>
        );
      })}
    </div>
  );
}

export function BoardHeaderQuickActions({
  archived,
  filterCount,
  filterContent,
  onCreateIssue,
}: {
  archived: boolean;
  filterCount: number;
  filterContent: ReactNode;
  onCreateIssue: () => void;
}) {
  const [filterOpen, setFilterOpen] = useState(false);
  const filterLabel = `Filter${filterCount > 0 ? ` (${filterCount})` : ''}`;
  return (
    <>
      {archived ? null : (
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          title="New issue"
          aria-label="New issue"
          data-testid="issue-create-open"
          className="text-muted-foreground"
          onClick={onCreateIssue}
        >
          <PlusIcon />
        </Button>
      )}
      <Popover open={filterOpen} onOpenChange={setFilterOpen}>
        <PopoverTrigger
          render={
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              title={filterLabel}
              aria-label={filterLabel}
              data-testid="issue-filter-open"
              className={cn(
                'relative text-muted-foreground',
                filterCount > 0 && 'bg-muted text-foreground',
              )}
            >
              <FilterIcon />
              {filterCount > 0 ? (
                <span className="absolute top-1 right-1 size-1.5 rounded-full bg-status-warn" />
              ) : null}
            </Button>
          }
        />
        <PopoverContent align="end" sideOffset={4} className="w-72 p-2">
          <div className="flex max-h-[min(70vh,32rem)] flex-col gap-2 overflow-y-auto">
            <div className="flex items-center justify-between gap-2 px-1.5">
              <span className="font-medium text-sm">Filters</span>
              <Button type="button" variant="ghost" size="xs" onClick={() => setFilterOpen(false)}>
                Done
              </Button>
            </div>
            {filterContent}
          </div>
        </PopoverContent>
      </Popover>
    </>
  );
}
