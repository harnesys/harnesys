import type { NotificationSettingsResponse } from '@harnesys/contracts';
import { Link } from 'react-router';
import { studioPath } from '@/shared/config/routes';
import { buttonVariants } from '@/shared/ui/button';
import {
  RowListSkeleton,
  SettingsEmpty,
  SettingsErrorBanner,
  SettingsSection,
} from '@/shared/ui/settings-kit';
import { NotificationChannelCard } from './notification-channel-card';

export function NotificationChannelsSection({
  orgId,
  settings,
  pending,
  error,
  onRetry,
}: {
  orgId: string;
  settings: NotificationSettingsResponse | undefined;
  pending: boolean;
  error: string | null;
  onRetry: () => void;
}) {
  const channels = (settings?.channels ?? []).filter((channel) => channel.source === 'addon');
  return (
    <SettingsSection
      label="Channels"
      count={channels.length}
      description="Add-on delivery channels available to your account, each with its own destination and categories."
      testId="notification-channels-section"
    >
      {pending ? <RowListSkeleton rows={2} testId="notification-channels-loading" /> : null}
      {error ? (
        <SettingsErrorBanner
          message={error}
          onRetry={onRetry}
          testId="notification-channels-error"
        />
      ) : null}
      {!pending && !error && channels.length === 0 ? (
        <SettingsEmpty
          title="No add-on channels"
          description="Install or connect an add-on that offers per-user notification delivery to configure its channel here."
          action={
            <Link
              to={studioPath.settings(orgId, 'addons')}
              className={buttonVariants({ variant: 'outline', size: 'sm' })}
              data-testid="notification-channels-manage-addons"
            >
              Open add-ons settings
            </Link>
          }
          testId="notification-channels-empty"
        />
      ) : null}
      {!pending && !error
        ? channels.map((channel) => (
            <NotificationChannelCard
              key={`${orgId}:${channel.kind}`}
              orgId={orgId}
              channel={channel}
            />
          ))
        : null}
    </SettingsSection>
  );
}
