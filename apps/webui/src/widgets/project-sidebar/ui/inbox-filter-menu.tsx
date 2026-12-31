import { CheckCheckIcon } from 'lucide-react';
import type { Thread } from '@/entities/thread';
import { useInboxUnread, useInboxUnreadByKind, useMarkAllInboxRead } from '@/features/manage-inbox';
import { useOrgId } from '@/shared/config/location';
import { Badge } from '@/shared/ui/badge';
import {
  INBOX_EVENT_SECTION_LABELS,
  INBOX_EVENT_SECTION_ORDER,
  type InboxEventSectionKey,
  type InboxSort,
  inboxThreadSectionCounts,
} from '../model/inbox-events';
import { hasActiveInboxFilters, useInboxFilter } from '../model/inbox-filter.store';
import type { SidebarMenuSection } from './sidebar-menu';

const SORT_OPTIONS: readonly { value: InboxSort; label: string }[] = [
  { value: 'newest', label: 'Newest first' },
  { value: 'oldest', label: 'Oldest first' },
];

export function useInboxMenuSections({
  waitingThreads = [],
  errorThreads = [],
}: {
  waitingThreads?: readonly Thread[];
  errorThreads?: readonly Thread[];
} = {}): SidebarMenuSection[] {
  const orgId = useOrgId() ?? '';
  const status = useInboxFilter((state) => state.status);
  const hiddenKinds = useInboxFilter((state) => state.hiddenKinds);
  const sort = useInboxFilter((state) => state.sort);
  const setStatus = useInboxFilter((state) => state.setStatus);
  const toggleKind = useInboxFilter((state) => state.toggleKind);
  const setSort = useInboxFilter((state) => state.setSort);
  const reset = useInboxFilter((state) => state.reset);
  const unread = useInboxUnread(orgId).data?.unread ?? 0;
  const unreadByKind = useInboxUnreadByKind(orgId);
  const threadCounts = inboxThreadSectionCounts(waitingThreads, errorThreads);
  const sectionCounts: Record<InboxEventSectionKey, number> = {
    ...unreadByKind,
    ...threadCounts,
  };
  const markAll = useMarkAllInboxRead();
  const filtersActive = hasActiveInboxFilters({ status, hiddenKinds, sort });
  const sections: SidebarMenuSection[] = [
    {
      id: 'show',
      label: 'Show',
      items: [
        {
          kind: 'radio',
          id: 'status',
          value: status,
          onValueChange: (value) => {
            if (value === 'unread' || value === 'history') {
              setStatus(value);
            }
          },
          options: [
            { value: 'unread', label: 'Unread', testId: 'inbox-filter-status-unread' },
            { value: 'history', label: 'History', testId: 'inbox-filter-status-history' },
          ],
        },
      ],
    },
    {
      id: 'sections',
      label: 'Sections',
      items: INBOX_EVENT_SECTION_ORDER.map((kind) => {
        const count = sectionCounts[kind];
        return {
          kind: 'checkbox' as const,
          id: kind,
          label: INBOX_EVENT_SECTION_LABELS[kind],
          testId: `inbox-filter-kind-${kind}`,
          checked: !hiddenKinds.includes(kind),
          onCheckedChange: () => toggleKind(kind),
          trailing:
            count > 0 ? (
              <Badge
                variant="secondary"
                className="ml-auto h-4 px-1.5 font-normal text-[10px] tabular-nums leading-none"
                data-testid={`inbox-filter-kind-count-${kind}`}
              >
                {count}
              </Badge>
            ) : undefined,
        };
      }),
    },
    {
      id: 'sort',
      label: 'Sort by',
      items: [
        {
          kind: 'radio',
          id: 'sort',
          value: sort,
          onValueChange: (value) => {
            if (value === 'newest' || value === 'oldest') {
              setSort(value);
            }
          },
          options: SORT_OPTIONS.map((option) => ({
            value: option.value,
            label: option.label,
            testId: `inbox-filter-sort-${option.value}`,
          })),
        },
      ],
    },
  ];
  if (status === 'unread') {
    sections.push({
      id: 'actions',
      label: 'Actions',
      items: [
        {
          kind: 'action',
          id: 'mark-all-read',
          label: 'Mark all read',
          icon: CheckCheckIcon,
          disabled: markAll.isPending || unread === 0,
          onClick: () => markAll.mutate(),
          testId: 'inbox-mark-all-read',
        },
      ],
    });
  }
  if (filtersActive) {
    sections.push({
      id: 'reset',
      items: [
        {
          kind: 'action',
          id: 'reset-filters',
          label: 'Reset filters',
          onClick: reset,
          testId: 'inbox-filter-reset',
        },
      ],
    });
  }
  return sections;
}
