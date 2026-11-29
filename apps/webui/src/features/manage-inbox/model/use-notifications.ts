import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect } from 'react';
import { watchNotificationsEvents } from '@/shared/api/events';
import {
  markNotificationRead,
  notificationsQuery,
  notificationsQueryKey,
} from '@/shared/api/notifications';

const BELL_LIMIT = 1;

/** Keeps every notification query for the org fresh from the events-watch SSE topic. */
function useNotificationsSync(orgId: string): void {
  const queryClient = useQueryClient();
  useEffect(() => {
    if (!orgId) {
      return;
    }
    return watchNotificationsEvents(orgId, () => {
      void queryClient.invalidateQueries({ queryKey: notificationsQueryKey(orgId) });
    });
  }, [orgId, queryClient]);
}

export function useInboxNotifications(orgId: string) {
  useNotificationsSync(orgId);
  return useQuery(notificationsQuery(orgId));
}

/** The list response carries the org-wide unread count, so the bell reuses it. */
export function useUnreadNotifications(orgId: string) {
  useNotificationsSync(orgId);
  return useQuery(notificationsQuery(orgId, { limit: BELL_LIMIT }));
}

export function useMarkNotificationRead(orgId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => markNotificationRead(orgId, id),
    onSettled: () => {
      void queryClient.invalidateQueries({ queryKey: notificationsQueryKey(orgId) });
    },
  });
}
