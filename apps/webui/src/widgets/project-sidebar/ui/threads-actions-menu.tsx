import { CheckCheckIcon } from 'lucide-react';
import { useThreadStore } from '@/entities/thread';
import { scheduleMarkAllThreadsRead } from '@/features/desk';
import { useOrgId } from '@/shared/config/location';
import { DropdownMenuItem } from '@/shared/ui/dropdown-menu';

export function ThreadsMarkAllReadItem() {
  const orgId = useOrgId() ?? '';
  const hasUnread = useThreadStore((state) =>
    state.items.some((item) => item.orgId === orgId && item.unread),
  );
  return (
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
  );
}
