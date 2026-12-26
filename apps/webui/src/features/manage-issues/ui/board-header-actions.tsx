import type { BoardStatus } from '@harnesys/studio-shared';
import {
  ArrowUpDownIcon,
  CogIcon,
  Columns3Icon,
  DownloadIcon,
  FilterIcon,
  LayersIcon,
  PlusIcon,
  XIcon,
} from 'lucide-react';
import type { PageHeaderAction } from '@/shared/ui/page-header';
import { activeFilterCount } from '../model/issue-filters';
import type { EpicOption } from '../model/issue-hierarchy';
import type { IssueFilters, IssueSortField } from '../model/issue-view.store';

const SORT_FIELDS: readonly (readonly [IssueSortField, string])[] = [
  ['priority', 'Priority'],
  ['createdAt', 'Created'],
  ['updatedAt', 'Updated'],
  ['dueDate', 'Due date'],
  ['title', 'Title'],
  ['type', 'Type'],
  ['status', 'Status'],
];

export interface BoardHeaderActionsInput {
  archived: boolean;
  statuses: BoardStatus[];
  epics: EpicOption[];
  selectedEpic: EpicOption | undefined;
  filters: IssueFilters;
  hiddenStatuses: string[];
  epicRailOpen: boolean;
  sortField: IssueSortField;
  onClearEpic: () => void;
  onToggleEpics: () => void;
  onCreateIssue: () => void;
  onExportJson: () => void;
  onOpenFilters: () => void;
  onToggleColumn: (key: string) => void;
  onSort: (field: IssueSortField) => void;
  onOpenSettings: () => void;
}

export function boardHeaderActions({
  archived,
  statuses,
  epics,
  selectedEpic,
  filters,
  hiddenStatuses,
  epicRailOpen,
  sortField,
  onClearEpic,
  onToggleEpics,
  onCreateIssue,
  onExportJson,
  onOpenFilters,
  onToggleColumn,
  onSort,
  onOpenSettings,
}: BoardHeaderActionsInput): PageHeaderAction[] {
  const items: PageHeaderAction[] = [];
  if (selectedEpic) {
    items.push({
      id: 'clear-epic',
      label: `Epic: ${selectedEpic.title}`,
      icon: <XIcon className="size-3.5" />,
      testId: 'epic-filter-chip',
      section: 'primary',
      onClick: onClearEpic,
    });
  }
  if (epics.length > 0) {
    items.push({
      id: 'epics',
      label: epicRailOpen ? 'Hide epics' : 'Show epics',
      icon: <LayersIcon className="size-3.5" />,
      testId: 'epic-rail-toggle',
      section: 'primary',
      variant: 'outline',
      onClick: onToggleEpics,
    });
  }
  if (!archived) {
    items.push({
      id: 'new-issue',
      label: 'New issue',
      icon: <PlusIcon className="size-3.5" />,
      testId: 'issue-create-open',
      section: 'primary',
      variant: 'default',
      onClick: onCreateIssue,
    });
  }
  const filterCount = activeFilterCount(filters);
  items.push(
    {
      id: 'export-json',
      label: 'Export JSON',
      icon: <DownloadIcon className="size-3.5" />,
      testId: 'issue-export-json',
      section: 'secondary',
      variant: 'outline',
      onClick: onExportJson,
    },
    {
      id: 'filters',
      label: `Filter${filterCount > 0 ? ` (${filterCount})` : ''}`,
      icon: <FilterIcon className="size-3.5" />,
      testId: 'issue-filter-open',
      section: 'secondary',
      onClick: onOpenFilters,
    },
  );
  items.push(
    {
      id: 'columns',
      label: 'Columns',
      icon: <Columns3Icon className="size-3.5" />,
      testId: 'issue-columns-menu',
      section: 'secondary',
      items: statuses.map((status) => ({
        id: `column:${status.key}`,
        label: status.label,
        checked: !hiddenStatuses.includes(status.key),
        testId: `issue-columns-menu-${status.key}`,
        onCheckedChange: () => onToggleColumn(status.key),
      })),
    },
    {
      id: 'sort',
      label: 'Sort',
      icon: <ArrowUpDownIcon className="size-3.5" />,
      testId: 'issue-sort-menu',
      section: 'secondary',
      items: SORT_FIELDS.map(([field, label]) => ({
        id: `sort:${field}`,
        label,
        selected: sortField === field,
        testId: `issue-sort-menu-${field}`,
        onClick: () => onSort(field),
      })),
    },
  );
  items.push({
    id: 'settings',
    label: 'Board settings',
    icon: <CogIcon className="size-3.5" />,
    testId: 'board-settings-open',
    section: 'secondary',
    variant: 'outline',
    onClick: onOpenSettings,
  });
  return items;
}
