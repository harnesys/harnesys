import { CheckCheckIcon, ListFilterIcon } from 'lucide-react';
import { useInboxUnread, useMarkAllInboxRead } from '@/features/manage-inbox';
import { useOrgId } from '@/shared/config/location';
import { cn } from '@/shared/lib/utils';
import { Button } from '@/shared/ui/button';
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/shared/ui/dropdown-menu';
import {
  INBOX_EVENT_SECTION_LABELS,
  INBOX_EVENT_SECTION_ORDER,
  type InboxSort,
} from '../model/inbox-events';
import { hasActiveInboxFilters, useInboxFilter } from '../model/inbox-filter.store';

const SORT_OPTIONS: readonly { value: InboxSort; label: string }[] = [
  { value: 'newest', label: 'Newest first' },
  { value: 'oldest', label: 'Oldest first' },
];

export function InboxFilterMenu() {
  const orgId = useOrgId() ?? '';
  const status = useInboxFilter((state) => state.status);
  const hiddenKinds = useInboxFilter((state) => state.hiddenKinds);
  const sort = useInboxFilter((state) => state.sort);
  const setStatus = useInboxFilter((state) => state.setStatus);
  const toggleKind = useInboxFilter((state) => state.toggleKind);
  const setSort = useInboxFilter((state) => state.setSort);
  const reset = useInboxFilter((state) => state.reset);
  const unread = useInboxUnread(orgId).data?.unread ?? 0;
  const markAll = useMarkAllInboxRead();
  const filtersActive = hasActiveInboxFilters({ status, hiddenKinds, sort });
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <Button
            type="button"
            variant="ghost"
            size="icon-xs"
            title="Filter and sort inbox"
            aria-label="Filter and sort inbox"
            data-testid="inbox-filter"
            className="relative"
          />
        }
      >
        <ListFilterIcon
          className={cn(
            'size-3.5 text-sidebar-foreground/50 group-hover/button:text-sidebar-foreground',
            filtersActive && 'text-sidebar-foreground/70',
          )}
        />
        {filtersActive ? (
          <span className="absolute top-1 right-1 size-1.5 rounded-full bg-sidebar-foreground/60">
            <span className="sr-only">Filter active</span>
          </span>
        ) : null}
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-56">
        <DropdownMenuGroup>
          <DropdownMenuLabel>Show</DropdownMenuLabel>
          <DropdownMenuRadioGroup
            value={status}
            onValueChange={(value) => {
              if (value === 'unread' || value === 'history') {
                setStatus(value);
              }
            }}
          >
            <DropdownMenuRadioItem value="unread" data-testid="inbox-filter-status-unread">
              Unread
            </DropdownMenuRadioItem>
            <DropdownMenuRadioItem value="history" data-testid="inbox-filter-status-history">
              History
            </DropdownMenuRadioItem>
          </DropdownMenuRadioGroup>
        </DropdownMenuGroup>
        <DropdownMenuSeparator />
        <DropdownMenuGroup>
          <DropdownMenuLabel>Sections</DropdownMenuLabel>
          {INBOX_EVENT_SECTION_ORDER.map((kind) => (
            <DropdownMenuCheckboxItem
              key={kind}
              checked={!hiddenKinds.includes(kind)}
              onCheckedChange={() => {
                toggleKind(kind);
              }}
              data-testid={`inbox-filter-kind-${kind}`}
            >
              {INBOX_EVENT_SECTION_LABELS[kind]}
            </DropdownMenuCheckboxItem>
          ))}
        </DropdownMenuGroup>
        <DropdownMenuSeparator />
        <DropdownMenuGroup>
          <DropdownMenuLabel>Sort by</DropdownMenuLabel>
          <DropdownMenuRadioGroup
            value={sort}
            onValueChange={(value) => {
              if (value === 'newest' || value === 'oldest') {
                setSort(value);
              }
            }}
          >
            {SORT_OPTIONS.map((option) => (
              <DropdownMenuRadioItem
                key={option.value}
                value={option.value}
                data-testid={`inbox-filter-sort-${option.value}`}
              >
                {option.label}
              </DropdownMenuRadioItem>
            ))}
          </DropdownMenuRadioGroup>
        </DropdownMenuGroup>
        {status === 'unread' ? (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuGroup>
              <DropdownMenuLabel>Actions</DropdownMenuLabel>
              <DropdownMenuItem
                disabled={markAll.isPending || unread === 0}
                onClick={() => {
                  markAll.mutate();
                }}
                data-testid="inbox-mark-all-read"
              >
                <CheckCheckIcon className="size-3.5" />
                Mark all read
              </DropdownMenuItem>
            </DropdownMenuGroup>
          </>
        ) : null}
        {filtersActive ? (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuGroup>
              <DropdownMenuItem onClick={reset} data-testid="inbox-filter-reset">
                Reset filters
              </DropdownMenuItem>
            </DropdownMenuGroup>
          </>
        ) : null}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
