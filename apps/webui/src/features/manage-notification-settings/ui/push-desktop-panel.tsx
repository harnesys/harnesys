import { SettingsErrorBanner, SettingsToggle, SettingsWarnBanner } from '@/shared/ui/settings-kit';

export function PushDesktopPanel({
  supported,
  enabled,
  permissionGranted,
  pending,
  settingsReady,
  error,
  onToggle,
  autostartSupported = false,
  autostartEnabled = false,
  autostartPending = false,
  onToggleAutostart,
}: {
  supported: boolean;
  enabled: boolean;
  permissionGranted: boolean | null;
  pending: boolean;
  settingsReady: boolean;
  error: string | null;
  onToggle: (enabled: boolean) => void;
  autostartSupported?: boolean;
  autostartEnabled?: boolean;
  autostartPending?: boolean;
  onToggleAutostart?: (enabled: boolean) => void;
}) {
  if (!supported) {
    return (
      <SettingsWarnBanner
        title="Desktop notifications are not available"
        testId="push-desktop-unsupported"
      >
        This build does not expose native desktop notifications.
      </SettingsWarnBanner>
    );
  }
  return (
    <div className="flex flex-col gap-2">
      {permissionGranted === false ? (
        <SettingsWarnBanner title="System notifications are blocked" testId="push-desktop-denied">
          Allow Harnesys in your operating system notification settings, then enable desktop
          notifications here.
        </SettingsWarnBanner>
      ) : null}
      <SettingsToggle
        id="notification-desktop-enabled"
        label="Desktop notifications"
        description="Show native system notifications while Harnesys is running, including from the tray."
        checked={enabled}
        disabled={pending || !settingsReady}
        onCheckedChange={onToggle}
        testId="notification-desktop-enabled"
      />
      {autostartSupported && onToggleAutostart ? (
        <SettingsToggle
          id="notification-desktop-autostart"
          label="Start Harnesys at login"
          description="Runs Harnesys in the tray after you sign in so desktop notifications arrive without opening the window. On Windows the taskbar icon shows an overlay badge for unread items."
          checked={autostartEnabled}
          disabled={autostartPending}
          onCheckedChange={onToggleAutostart}
          testId="notification-desktop-autostart"
        />
      ) : null}
      <p className="text-muted-foreground text-sm" data-testid="push-desktop-tray-note">
        Desktop notifications arrive only while Harnesys is running. Choosing Quit Harnesys from the
        tray menu stops notifications until the next launch.
      </p>
      {error ? <SettingsErrorBanner message={error} testId="push-desktop-error" /> : null}
    </div>
  );
}
