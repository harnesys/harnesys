import { Link } from 'react-router';
import { studioPath } from '@/shared/config/routes';
import { buttonVariants } from '@/shared/ui/button';
import { SettingsErrorBanner, SettingsToggle, SettingsWarnBanner } from '@/shared/ui/settings-kit';
import type { BrowserPushAvailability, BrowserPushState } from '../model/push-service';

function guidanceFor(
  availability: BrowserPushAvailability,
): { title: string; text: string; installLink?: boolean } | null {
  switch (availability) {
    case 'insecure':
      return {
        title: 'HTTPS required',
        text: 'Push notifications work only over HTTPS. Open Harnesys through its HTTPS address and reload.',
      };
    case 'unsupported':
      return {
        title: 'Push notifications are not supported here',
        text: 'Use a browser with Web Push support, or install Harnesys as an app on this device.',
      };
    case 'ios-install':
      return {
        title: 'Add Harnesys to your Home Screen',
        text: 'On iPhone and iPad, push notifications work only in the installed app. Add Harnesys to the Home Screen, then open it from there.',
        installLink: true,
      };
    case 'development':
      return {
        title: 'Available in production builds',
        text: 'Service workers and push notifications are enabled in the production build of Harnesys.',
      };
    case 'available':
      return null;
    default: {
      const _exhaustive: never = availability;
      void _exhaustive;
      return null;
    }
  }
}

export function PushBrowserPanel({
  orgId,
  state,
  pending,
  error,
  onEnable,
  onDisable,
}: {
  orgId: string;
  state: BrowserPushState | null;
  pending: boolean;
  error: string | null;
  onEnable: () => void;
  onDisable: () => void;
}) {
  if (!state) {
    return (
      <p className="text-muted-foreground text-sm" data-testid="push-browser-checking">
        Checking this device…
      </p>
    );
  }
  const guidance = guidanceFor(state.availability);
  if (guidance) {
    return (
      <div className="flex flex-col gap-2" data-testid="push-browser-guidance">
        <SettingsWarnBanner title={guidance.title} testId={`push-browser-${state.availability}`}>
          <p>{guidance.text}</p>
          {guidance.installLink ? (
            <Link
              to={studioPath.settings(orgId, 'install')}
              className={buttonVariants({ variant: 'outline', size: 'sm', className: 'mt-2' })}
              data-testid="push-browser-install-link"
            >
              Open Install app settings
            </Link>
          ) : null}
        </SettingsWarnBanner>
        {error ? <SettingsErrorBanner message={error} testId="push-browser-error" /> : null}
      </div>
    );
  }
  const subscribed = state.endpoint !== null;
  const blocked = state.permission === 'denied';
  return (
    <div className="flex flex-col gap-2">
      {blocked ? (
        <SettingsWarnBanner title="Notifications are blocked" testId="push-browser-denied">
          Allow notifications for this site in your browser settings, then reload the page to enable
          push notifications.
        </SettingsWarnBanner>
      ) : null}
      <SettingsToggle
        id="notification-push-device"
        label="Push notifications on this device"
        description={
          subscribed
            ? 'This browser is registered to receive push notifications.'
            : 'Register this browser to receive push notifications when Harnesys is closed.'
        }
        checked={subscribed}
        disabled={pending || (blocked && !subscribed)}
        onCheckedChange={(checked) => {
          if (checked) {
            onEnable();
          } else {
            onDisable();
          }
        }}
        testId="notification-push-device"
      />
      {error ? <SettingsErrorBanner message={error} testId="push-browser-error" /> : null}
    </div>
  );
}
