import { useQuery } from '@tanstack/react-query';
import { SubscriptionsSection } from '@/features/manage-automations';
import { notificationSettingsQuery } from '@/shared/api/notification-settings';
import { useOrgId } from '@/shared/config/location';
import { SettingsPageHead } from '@/shared/ui/settings-page';
import { errorMessage } from '../model/notification-kinds';
import { ApprovalSoundSection } from './approval-sound-section';
import { NotificationChannelsSection } from './notification-channels-section';
import { PushNotificationsSection } from './push-notifications-section';

export function NotificationSettingsPane() {
  const orgId = useOrgId() ?? '';
  const settingsQuery = useQuery(notificationSettingsQuery(orgId));
  const settingsError = settingsQuery.isError ? errorMessage(settingsQuery.error) : null;
  const retry = () => {
    void settingsQuery.refetch();
  };

  return (
    <div className="flex w-full flex-col gap-6" data-testid="notification-settings-pane">
      <SettingsPageHead
        title="Notifications"
        description="Push notifications, add-on channels, sounds, and the subscriptions behind the alerts."
      />
      <PushNotificationsSection
        orgId={orgId}
        settings={settingsQuery.data}
        pending={settingsQuery.isPending && Boolean(orgId)}
        error={settingsError}
        onRetry={retry}
      />
      <NotificationChannelsSection
        orgId={orgId}
        settings={settingsQuery.data}
        pending={settingsQuery.isPending && Boolean(orgId)}
        error={settingsError}
        onRetry={retry}
      />
      <ApprovalSoundSection />
      <SubscriptionsSection />
    </div>
  );
}
