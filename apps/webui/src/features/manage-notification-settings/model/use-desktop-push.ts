import {
  DEFAULT_PUSH_NOTIFICATION_KINDS,
  NOTIFICATION_PUSH_CHANNEL,
  type NotificationSettingsResponse,
} from '@harnesys/contracts';
import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import {
  applyNotificationChannelUpdate,
  notificationSettingsQueryKey,
  updateNotificationChannel,
} from '@/shared/api/notification-settings';
import { toast } from '@/shared/ui/toast';
import {
  isDesktopAutostartEnabled,
  isDesktopAutostartSupported,
  isDesktopNotificationPermissionGranted,
  isDesktopNotificationsEnabled,
  isDesktopNotificationsSupported,
  requestDesktopNotificationPermission,
  setDesktopAutostartEnabled,
  setDesktopNotificationsEnabled,
  showDesktopNotification,
} from './desktop-notifications';
import { errorMessage } from './notification-kinds';

export interface DesktopPushController {
  supported: boolean;
  enabled: boolean;
  permissionGranted: boolean | null;
  pending: boolean;
  testPending: boolean;
  error: string | null;
  toggle: (enabled: boolean, settings: NotificationSettingsResponse | undefined) => void;
  sendTest: () => void;
  autostartSupported: boolean;
  autostartEnabled: boolean;
  autostartPending: boolean;
  toggleAutostart: (enabled: boolean) => void;
}

export function useDesktopPush(orgId: string): DesktopPushController {
  const queryClient = useQueryClient();
  const [enabled, setEnabled] = useState(() => isDesktopNotificationsEnabled(orgId));
  const [permissionGranted, setPermissionGranted] = useState<boolean | null>(null);
  const [pending, setPending] = useState(false);
  const [testPending, setTestPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [autostartEnabled, setAutostartEnabled] = useState(false);
  const [autostartPending, setAutostartPending] = useState(false);
  const supported = isDesktopNotificationsSupported();
  const autostartSupported = isDesktopAutostartSupported();

  useEffect(() => {
    if (!isDesktopAutostartSupported()) {
      setAutostartEnabled(false);
      return;
    }
    let cancelled = false;
    void isDesktopAutostartEnabled().then((enabled) => {
      if (!cancelled) {
        setAutostartEnabled(enabled);
      }
    });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    setEnabled(isDesktopNotificationsEnabled(orgId));
    setError(null);
    if (!isDesktopNotificationsSupported()) {
      setPermissionGranted(false);
      return;
    }
    let cancelled = false;
    setPermissionGranted(null);
    void isDesktopNotificationPermissionGranted().then((granted) => {
      if (!cancelled) {
        setPermissionGranted(granted);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [orgId]);

  const toggle = (nextEnabled: boolean, settings: NotificationSettingsResponse | undefined) => {
    if (pending) {
      return;
    }
    setPending(true);
    setError(null);
    void (async () => {
      try {
        if (!nextEnabled) {
          setDesktopNotificationsEnabled(orgId, false);
          setEnabled(false);
          toast.add({ title: 'Desktop notifications disabled', type: 'success' });
          return;
        }
        if (!settings) {
          throw new Error('Notification settings are still loading.');
        }
        const granted = await requestDesktopNotificationPermission();
        setPermissionGranted(granted);
        if (!granted) {
          throw new Error(
            'Desktop notification permission is not granted. Allow Harnesys in your system notification settings and try again.',
          );
        }
        const pushChannel = settings.channels.find(
          (channel) => channel.kind === NOTIFICATION_PUSH_CHANNEL,
        );
        if (!pushChannel) {
          throw new Error('Push notification settings are unavailable.');
        }
        if (pushChannel.hasPreference === false) {
          const updated = await updateNotificationChannel(orgId, NOTIFICATION_PUSH_CHANNEL, {
            enabledKinds: [...DEFAULT_PUSH_NOTIFICATION_KINDS],
          });
          applyNotificationChannelUpdate(queryClient, orgId, NOTIFICATION_PUSH_CHANNEL, updated);
          await queryClient.invalidateQueries({
            queryKey: notificationSettingsQueryKey(orgId),
          });
        }
        setDesktopNotificationsEnabled(orgId, true);
        setEnabled(true);
        toast.add({ title: 'Desktop notifications enabled', type: 'success' });
      } catch (err) {
        const message = errorMessage(err);
        setError(message);
        toast.add({
          title: 'Desktop notification change failed',
          description: message,
          type: 'error',
        });
      } finally {
        setPending(false);
      }
    })();
  };

  const sendTest = () => {
    if (testPending) {
      return;
    }
    setTestPending(true);
    setError(null);
    void (async () => {
      try {
        let granted = await isDesktopNotificationPermissionGranted();
        if (!granted) {
          granted = await requestDesktopNotificationPermission();
        }
        setPermissionGranted(granted);
        if (!granted) {
          throw new Error(
            'Allow notifications for Harnesys in your system settings to send a test.',
          );
        }
        const shown = await showDesktopNotification({
          title: 'Harnesys test notification',
          body: 'This is a test notification from Harnesys.',
          url: `/o/${orgId}/`,
        });
        if (!shown) {
          throw new Error(
            'The desktop notification could not be shown. Check system notification permissions and try again.',
          );
        }
        toast.add({ title: 'Test notification sent', type: 'success' });
      } catch (err) {
        const message = errorMessage(err);
        setError(message);
        toast.add({ title: 'Test notification failed', description: message, type: 'error' });
      } finally {
        setTestPending(false);
      }
    })();
  };

  const toggleAutostart = (nextEnabled: boolean) => {
    if (autostartPending) {
      return;
    }
    setAutostartPending(true);
    setError(null);
    void (async () => {
      try {
        await setDesktopAutostartEnabled(nextEnabled);
        setAutostartEnabled(nextEnabled);
        toast.add({
          title: nextEnabled ? 'Autostart enabled' : 'Autostart disabled',
          type: 'success',
        });
      } catch (err) {
        const message = errorMessage(err);
        setError(message);
        toast.add({
          title: 'Autostart change failed',
          description: message,
          type: 'error',
        });
      } finally {
        setAutostartPending(false);
      }
    })();
  };

  return {
    supported,
    enabled,
    permissionGranted,
    pending,
    testPending,
    error,
    toggle,
    sendTest,
    autostartSupported,
    autostartEnabled,
    autostartPending,
    toggleAutostart,
  };
}
