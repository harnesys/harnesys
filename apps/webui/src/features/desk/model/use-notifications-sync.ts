import { useQueryClient } from '@tanstack/react-query';
import { useEffect } from 'react';
import { useNavigate } from 'react-router';
import { watchNotificationsEvents } from '@/shared/api/inbox-events';
import { createRunToastNav, toastNotification } from '../model/run-attention-toast';
import { applyNotificationCreated } from './patch-inbox';

export function useNotificationsSync(orgId: string | null): void {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  useEffect(() => {
    if (!orgId) {
      return;
    }
    const nav = createRunToastNav(orgId, (to) => void navigate(to));
    return watchNotificationsEvents(orgId, (frame) => {
      applyNotificationCreated(queryClient, orgId, frame.notification);
      toastNotification(frame.notification, nav);
    });
  }, [orgId, queryClient, navigate]);
}
