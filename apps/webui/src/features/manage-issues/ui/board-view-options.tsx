import { ChartGanttIcon, KanbanIcon, ListIcon, type LucideIcon, WorkflowIcon } from 'lucide-react';
import { cn } from '@/shared/lib/utils';
import { Button } from '@/shared/ui/button';
import type { PageHeaderSegmented } from '@/shared/ui/page-header';
import type { IssueViewMode } from '../model/issue-view.store';

export interface BoardViewOption {
  value: IssueViewMode;
  label: string;
  title: string;
  testId: string;
  icon: LucideIcon;
}

export const BOARD_VIEW_OPTIONS: readonly BoardViewOption[] = [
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
      const tab = BOARD_VIEW_OPTIONS.find((item) => item.value === next);
      if (tab) {
        onChange(tab.value);
      }
    },
    options: BOARD_VIEW_OPTIONS.map((tab) => ({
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
      {BOARD_VIEW_OPTIONS.map((tab) => {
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
