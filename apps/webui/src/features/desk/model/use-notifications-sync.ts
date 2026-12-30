import { NOTIFICATION_PUSH_CHANNEL, type NotificationRecord } from '@harnesys/contracts';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect } from 'react';
import { useNavigate } from 'react-router';
import { workflowRunSubjectHref } from '@/features/manage-inbox/model/inbox-navigation';
import {
  isDesktopNotificationsEnabled,
  showDesktopNotification,
} from '@/features/manage-notification-settings/model/desktop-notifications';
import { isTauriShell } from '@/features/pwa/model/pwa';
import { inboxScopeKey } from '@/shared/api/inbox';
import { watchNotificationsEvents } from '@/shared/api/inbox-events';
import { notificationSettingsQuery } from '@/shared/api/notification-settings';
import { createRunToastNav, toastNotification } from '../model/run-attention-toast';
import { applyNotificationCreated } from './patch-inbox';

export function useNotificationsSync(orgId: string | null): void {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const settings = useQuery({
    ...notificationSettingsQuery(orgId ?? ''),
    enabled: Boolean(orgId) && isTauriShell(),
  });
  const enabledKindsKey = (
    settings.data?.channels.find((channel) => channel.kind === NOTIFICATION_PUSH_CHANNEL)
      ?.enabledKinds ?? []
  ).join(',');
  useEffect(() => {
    if (!orgId) {
      return;
    }
    const enabledKinds = new Set(enabledKindsKey.split(',').filter((kind) => kind !== ''));
    const nav = createRunToastNav(orgId, (to) => void navigate(to));
    return watchNotificationsEvents(orgId, (frame) => {
      if (frame.notification.kind === 'skill_update') {
        void queryClient.invalidateQueries({ queryKey: inboxScopeKey(orgId) });
      } else {
        applyNotificationCreated(queryClient, orgId, frame.notification);
      }
      toastNotification(frame.notification, nav);
      if (
        isTauriShell() &&
        isDesktopNotificationsEnabled(orgId) &&
        enabledKinds.has(frame.notification.kind) &&
        (document.hidden || !document.hasFocus())
      ) {
        void showDesktopNotification({
          title: frame.notification.title,
          body: frame.notification.text,
          url: notificationUrl(orgId, frame.notification),
        });
      }
    });
  }, [orgId, queryClient, navigate, enabledKindsKey]);
}

function notificationUrl(orgId: string, notification: NotificationRecord): string {
  if (notification.sourceKind === 'workflow_run') {
    const href = workflowRunSubjectHref(orgId, notification);
    if (href !== null) {
      return href;
    }
  }
  const href = notification.fields.find((field) => field.href?.startsWith('/'))?.href;
  return href ?? `/o/${orgId}/`;
}
