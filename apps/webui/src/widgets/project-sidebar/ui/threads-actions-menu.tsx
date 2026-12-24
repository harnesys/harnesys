import { useQueryClient } from '@tanstack/react-query';
import { CheckCheckIcon } from 'lucide-react';
import { useCallback, useSyncExternalStore } from 'react';
import { useThreadStore } from '@/entities/thread';
import { cachedThreadUnread, scheduleMarkAllThreadsRead } from '@/features/desk';
import { useOrgId } from '@/shared/config/location';
import type { SidebarMenuActionItem } from './sidebar-menu';

export function useThreadsMarkAllReadItem(): SidebarMenuActionItem {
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
  return {
    kind: 'action',
    id: 'mark-all-read',
    label: 'Mark all as read',
    icon: CheckCheckIcon,
    testId: 'threads-mark-all-read',
    disabled: !(storeHasUnread || cacheHasUnread),
    onClick: () => {
      if (orgId) {
        scheduleMarkAllThreadsRead(orgId);
      }
    },
  };
}
