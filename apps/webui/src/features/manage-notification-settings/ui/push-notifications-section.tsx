import {
  NOTIFICATION_PUSH_CHANNEL,
  type NotificationKind,
  type NotificationSettingsResponse,
} from '@harnesys/contracts';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { isTauriShell } from '@/features/pwa/model/pwa';
import {
  applyNotificationChannelUpdate,
  notificationSettingsQueryKey,
  updateNotificationChannel,
} from '@/shared/api/notification-settings';
import { Button } from '@/shared/ui/button';
import {
  SettingsErrorBanner,
  SettingsField,
  SettingsSection,
  SettingsWarnBanner,
} from '@/shared/ui/settings-kit';
import { toast } from '@/shared/ui/toast';
import { errorMessage } from '../model/notification-kinds';
import { useBrowserPush } from '../model/use-browser-push';
import { useDesktopPush } from '../model/use-desktop-push';
import { CategoryMatrix } from './category-matrix';
import { PushBrowserPanel } from './push-browser-panel';
import { PushDesktopPanel } from './push-desktop-panel';
import { PushDevicesList } from './push-devices-list';

export function PushNotificationsSection({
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
  const desktop = isTauriShell();
  const queryClient = useQueryClient();
  const browser = useBrowserPush(orgId);
  const desktopPush = useDesktopPush(orgId);
  const pushChannel = settings?.channels.find(
    (channel) => channel.kind === NOTIFICATION_PUSH_CHANNEL,
  );
  const categoryMutation = useMutation({
    mutationFn: (enabledKinds: NotificationKind[]) =>
      updateNotificationChannel(orgId, NOTIFICATION_PUSH_CHANNEL, { enabledKinds }),
    onSuccess: (response) => {
      applyNotificationChannelUpdate(queryClient, orgId, NOTIFICATION_PUSH_CHANNEL, response);
      void queryClient.invalidateQueries({ queryKey: notificationSettingsQueryKey(orgId) });
    },
    onError: (err) => {
      toast.add({
        title: 'Could not update notification categories',
        description: errorMessage(err),
        type: 'error',
      });
    },
  });

  const handleTest = () => {
    if (desktop) {
      desktopPush.sendTest();
      return;
    }
    browser.sendTest();
  };
  const testPending = desktop ? desktopPush.testPending : browser.pending;
  const browserTestUnavailable = browser.state === null || browser.state.endpoint === null;
  const testDisabled = desktop
    ? !desktopPush.supported || testPending
    : browserTestUnavailable || testPending;

  return (
    <SettingsSection
      label="Push notifications"
      description="Where Harnesys reaches you outside the inbox, and which categories each channel delivers."
      testId="notification-push-section"
    >
      {pending ? (
        <p className="text-muted-foreground text-sm" data-testid="notification-push-loading">
          Loading notification settings…
        </p>
      ) : null}
      {error ? (
        <SettingsErrorBanner
          message={error}
          onRetry={onRetry}
          testId="notification-push-settings-error"
        />
      ) : null}
      {!pending && !error && settings ? (
        <>
          {desktop ? (
            <PushDesktopPanel
              supported={desktopPush.supported}
              enabled={desktopPush.enabled}
              permissionGranted={desktopPush.permissionGranted}
              pending={desktopPush.pending}
              settingsReady
              error={desktopPush.error}
              onToggle={(enabled) => desktopPush.toggle(enabled, settings)}
              autostartSupported={desktopPush.autostartSupported}
              autostartEnabled={desktopPush.autostartEnabled}
              autostartPending={desktopPush.autostartPending}
              onToggleAutostart={desktopPush.toggleAutostart}
            />
          ) : (
            <PushBrowserPanel
              orgId={orgId}
              state={browser.state}
              pending={browser.pending}
              error={browser.error}
              onEnable={() => browser.enable(settings.push.vapidPublicKey)}
              onDisable={browser.disable}
            />
          )}

          <SettingsField
            label="Categories"
            description="Choose which notification types this channel delivers."
            testId="push-categories"
            wide
          >
            {pushChannel ? (
              <div className="flex w-full flex-col gap-2">
                <CategoryMatrix
                  enabledKinds={pushChannel.enabledKinds}
                  disabled={categoryMutation.isPending}
                  onToggle={(kind, checked) => {
                    if (categoryMutation.isPending) {
                      return;
                    }
                    categoryMutation.mutate(
                      checked
                        ? [...pushChannel.enabledKinds, kind]
                        : pushChannel.enabledKinds.filter((item) => item !== kind),
                    );
                  }}
                  testIdPrefix="push-category"
                />
                {categoryMutation.isError ? (
                  <SettingsErrorBanner
                    message={errorMessage(categoryMutation.error)}
                    testId="push-category-error"
                  />
                ) : null}
              </div>
            ) : (
              <SettingsWarnBanner title="Push preferences are unavailable">
                The server did not return the push notification channel.
              </SettingsWarnBanner>
            )}
          </SettingsField>

          <SettingsField
            label="Registered devices"
            description="Browsers and devices that receive push notifications for your account."
            testId="push-devices"
            wide
          >
            <div className="w-full">
              <PushDevicesList
                devices={settings.push.devices}
                localEndpoint={desktop ? null : (browser.state?.endpoint ?? null)}
                pending={browser.pending}
                onRemove={browser.removeDevice}
              />
            </div>
          </SettingsField>

          <SettingsField
            label="Test notification"
            description={
              desktop
                ? 'Show a local desktop test notification.'
                : 'Send a test notification to this browser through the push service.'
            }
            testId="push-test"
          >
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={testDisabled}
              onClick={handleTest}
              data-testid="push-test-send"
            >
              Send test
            </Button>
          </SettingsField>
        </>
      ) : null}
    </SettingsSection>
  );
}
