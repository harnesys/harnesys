import { CheckCheckIcon, EllipsisIcon } from 'lucide-react';
import { useThreadStore } from '@/entities/thread';
import { scheduleMarkAllThreadsRead } from '@/features/desk';
import { useOrgId } from '@/shared/config/location';
import { Button } from '@/shared/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/shared/ui/dropdown-menu';

export function ThreadsActionsMenu() {
  const orgId = useOrgId() ?? '';
  const hasUnread = useThreadStore((state) =>
    state.items.some((item) => item.orgId === orgId && item.unread),
  );
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <Button
            type="button"
            variant="ghost"
            size="icon-xs"
            title="Thread actions"
            aria-label="Thread actions"
            data-testid="threads-actions"
          />
        }
      >
        <EllipsisIcon className="size-3.5 text-sidebar-foreground/50 group-hover/button:text-sidebar-foreground" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-48">
        <DropdownMenuGroup>
          <DropdownMenuItem
            disabled={!hasUnread}
            data-testid="threads-mark-all-read"
            onClick={() => {
              if (orgId) {
                scheduleMarkAllThreadsRead(orgId);
              }
            }}
          >
            <CheckCheckIcon />
            Mark all as read
          </DropdownMenuItem>
        </DropdownMenuGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
