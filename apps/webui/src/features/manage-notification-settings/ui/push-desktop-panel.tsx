import { SettingsErrorBanner, SettingsToggle, SettingsWarnBanner } from '@/shared/ui/settings-kit';

export function PushDesktopPanel({
  supported,
  enabled,
  permissionGranted,
  pending,
  settingsReady,
  error,
  onToggle,
}: {
  supported: boolean;
  enabled: boolean;
  permissionGranted: boolean | null;
  pending: boolean;
  settingsReady: boolean;
  error: string | null;
  onToggle: (enabled: boolean) => void;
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
      {error ? <SettingsErrorBanner message={error} testId="push-desktop-error" /> : null}
    </div>
  );
}
