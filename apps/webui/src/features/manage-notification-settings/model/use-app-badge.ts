import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect } from 'react';
import { isTauriShell } from '@/features/pwa/model/pwa';
import { inboxQuery, inboxScopeKey } from '@/shared/api/inbox';
import { subscribeSessionDead } from '@/shared/api/session';
import { setDesktopBadge } from './desktop-notifications';

async function applyAppBadge(count: number): Promise<void> {
  if (isTauriShell()) {
    await setDesktopBadge(count);
    return;
  }
  if (typeof navigator === 'undefined') {
    return;
  }
  try {
    if (count > 0) {
      if (typeof navigator.setAppBadge === 'function') {
        await navigator.setAppBadge(count);
      }
      return;
    }
    if (typeof navigator.clearAppBadge === 'function') {
      await navigator.clearAppBadge();
    } else if (typeof navigator.setAppBadge === 'function') {
      await navigator.setAppBadge(0);
    }
  } catch {
    return;
  }
}

export function useAppBadge(orgId: string | null): void {
  const queryClient = useQueryClient();
  const inbox = useQuery({
    ...inboxQuery(orgId ?? '', { status: 'unread', limit: 1 }),
    enabled: Boolean(orgId),
  });
  const totalUnread = orgId ? (inbox.data?.unread ?? 0) : 0;

  useEffect(() => {
    if (!orgId) {
      void applyAppBadge(0);
      return;
    }
    void applyAppBadge(totalUnread);
  }, [orgId, totalUnread]);

  useEffect(() => {
    if (!orgId) {
      return;
    }
    let lastInvalidatedAt = 0;
    const refresh = () => {
      const now = Date.now();
      if (now - lastInvalidatedAt < 1000) {
        return;
      }
      lastInvalidatedAt = now;
      void queryClient.invalidateQueries({ queryKey: inboxScopeKey(orgId) });
    };
    const onVisibility = () => {
      if (document.visibilityState === 'visible') {
        refresh();
      }
    };
    window.addEventListener('focus', refresh);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.removeEventListener('focus', refresh);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [orgId, queryClient]);

  useEffect(() => {
    return subscribeSessionDead(() => {
      void applyAppBadge(0);
    });
  }, []);

  useEffect(() => {
    return () => {
      void applyAppBadge(0);
    };
  }, []);
}
