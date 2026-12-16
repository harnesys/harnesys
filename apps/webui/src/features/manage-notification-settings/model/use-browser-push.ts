import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { notificationSettingsQueryKey, sendPushTest } from '@/shared/api/notification-settings';
import { toast } from '@/shared/ui/toast';
import { errorMessage } from './notification-kinds';
import {
  type BrowserPushState,
  disableBrowserPush,
  enableBrowserPush,
  getBrowserPushState,
  removePushDevice,
} from './push-service';

export interface BrowserPushController {
  state: BrowserPushState | null;
  pending: boolean;
  error: string | null;
  enable: (vapidPublicKey: string) => void;
  disable: () => void;
  removeDevice: (endpoint: string) => void;
  sendTest: () => void;
}

export function useBrowserPush(orgId: string): BrowserPushController {
  const queryClient = useQueryClient();
  const [state, setState] = useState<BrowserPushState | null>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    void getBrowserPushState().then((next) => {
      if (!cancelled) {
        setState(next);
      }
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const sync = async () => {
    const next = await getBrowserPushState();
    setState(next);
  };

  const run = async (action: () => Promise<void>, successTitle: string) => {
    setPending(true);
    setError(null);
    try {
      await action();
      await queryClient.invalidateQueries({ queryKey: notificationSettingsQueryKey(orgId) });
      toast.add({ title: successTitle, type: 'success' });
    } catch (err) {
      const message = errorMessage(err);
      setError(message);
      toast.add({ title: 'Notification action failed', description: message, type: 'error' });
    } finally {
      setPending(false);
      await sync();
    }
  };

  const sendTest = () => {
    const endpoint = state?.endpoint;
    if (!endpoint) {
      setError('Enable push notifications on this device to send a test.');
      return;
    }
    setPending(true);
    setError(null);
    void sendPushTest(orgId, { endpoint })
      .then((result) => {
        if (result.sent > 0) {
          toast.add({
            title: 'Test notification sent',
            description: result.failed > 0 ? `${result.failed} device delivery failed.` : undefined,
            type: result.failed > 0 ? 'warning' : 'success',
          });
          return;
        }
        toast.add({
          title: 'Test notification failed',
          description: 'The push service rejected the test for this device.',
          type: 'error',
        });
      })
      .catch((err: unknown) => {
        const message = errorMessage(err);
        setError(message);
        toast.add({ title: 'Test notification failed', description: message, type: 'error' });
      })
      .finally(() => {
        setPending(false);
      });
  };

  return {
    state,
    pending,
    error,
    enable: (vapidPublicKey) => {
      void run(
        () => enableBrowserPush(orgId, vapidPublicKey),
        'Push notifications enabled on this device',
      );
    },
    disable: () => {
      void run(() => disableBrowserPush(orgId), 'Push notifications disabled on this device');
    },
    removeDevice: (endpoint) => {
      void run(() => removePushDevice(orgId, endpoint), 'Device removed');
    },
    sendTest,
  };
}
