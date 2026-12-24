import { useQueryClient } from '@tanstack/react-query';
import { CheckCheckIcon } from 'lucide-react';
import { useCallback, useSyncExternalStore } from 'react';
import { useThreadStore } from '@/entities/thread';
import { cachedThreadUnread, scheduleMarkAllThreadsRead } from '@/features/desk';
import { useOrgId } from '@/shared/config/location';
import { DropdownMenuItem } from '@/shared/ui/dropdown-menu';

export function ThreadsMarkAllReadItem() {
  const orgId = useOrgId() ?? '';
  const queryClient = useQueryClient();
  const storeHasUnread = useThreadStore((state) =>
    state.items.some((item) => item.orgId === orgId && item.unread),
  );
  const subscribe = useCallback(
    (listener: () => void) => queryClient.getQueryCache().subscribe(listener),
    [queryClient],
  );
  const cacheHasUnread = useSyncExternalStore(
    subscribe,
    () => cachedThreadUnread(queryClient, orgId),
    () => false,
  );
  const hasUnread = storeHasUnread || cacheHasUnread;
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
