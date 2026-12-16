import { NOTIFICATION_PUSH_CHANNEL } from '@harnesys/contracts';
import { useQuery } from '@tanstack/react-query';
import { isTauriShell } from '@/features/pwa/model/pwa';
import { notificationSettingsQuery } from '@/shared/api/notification-settings';
import { isDesktopNotificationsEnabled, showDesktopNotification } from './desktop-notifications';

export function useApprovalDesktopKinds(orgId: string | null): string {
  const settings = useQuery({
    ...notificationSettingsQuery(orgId ?? ''),
    enabled: Boolean(orgId) && isTauriShell(),
  });
  return (
    settings.data?.channels.find((channel) => channel.kind === NOTIFICATION_PUSH_CHANNEL)
      ?.enabledKinds ?? []
  ).join(',');
}

export function notifyApprovalDesktop(
  orgId: string,
  enabledKindsKey: string,
  question: string,
): void {
  const enabledKinds = new Set(enabledKindsKey.split(',').filter((kind) => kind !== ''));
  if (
    !isTauriShell() ||
    !isDesktopNotificationsEnabled(orgId) ||
    !enabledKinds.has('approval') ||
    (!document.hidden && document.hasFocus())
  ) {
    return;
  }
  void showDesktopNotification({
    title: 'Approval needed',
    body: question,
    url: `/o/${orgId}/`,
  });
}
