import type { NotificationSettingsResponse } from '@harnesys/contracts';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect } from 'react';
import {
  notificationSettingsQuery,
  notificationSettingsQueryKey,
} from '@/shared/api/notification-settings';
import { toast } from '@/shared/ui/toast';
import { errorMessage } from './notification-kinds';
import {
  detectBrowserPushAvailability,
  isPushSubscriptionChangeMessage,
  reconcilePushSubscription,
} from './push-service';

type ReconcileInput =
  | { kind: 'settings'; orgId: string; settings: NotificationSettingsResponse }
  | { kind: 'rotation'; orgId: string };

export function usePushSubscriptionReconcile(orgId: string | null): void {
  const queryClient = useQueryClient();
  const available = Boolean(orgId) && detectBrowserPushAvailability() === 'available';
  const settings = useQuery({
    ...notificationSettingsQuery(orgId ?? ''),
    enabled: available,
  });
  const { mutate: reconcile } = useMutation({
    mutationFn: async (input: ReconcileInput) => {
      if (input.kind === 'rotation') {
        await queryClient.invalidateQueries({
          queryKey: notificationSettingsQueryKey(input.orgId),
        });
        const latest = await queryClient.fetchQuery(notificationSettingsQuery(input.orgId));
        await reconcilePushSubscription(input.orgId, latest);
        return;
      }
      await reconcilePushSubscription(input.orgId, input.settings);
    },
    onError: (error) => {
      toast.add({
        title: 'Could not register push notifications',
        description: errorMessage(error),
        type: 'error',
      });
    },
  });

  useEffect(() => {
    if (!orgId || !settings.data) {
      return;
    }
    reconcile({ kind: 'settings', orgId, settings: settings.data });
  }, [orgId, settings.data, reconcile]);

  useEffect(() => {
    if (!orgId || typeof navigator === 'undefined' || !('serviceWorker' in navigator)) {
      return;
    }
    const onMessage = (event: MessageEvent) => {
      if (isPushSubscriptionChangeMessage(event.data)) {
        reconcile({ kind: 'rotation', orgId });
      }
    };
    navigator.serviceWorker.addEventListener('message', onMessage);
    return () => {
      navigator.serviceWorker.removeEventListener('message', onMessage);
    };
  }, [orgId, reconcile]);
}
