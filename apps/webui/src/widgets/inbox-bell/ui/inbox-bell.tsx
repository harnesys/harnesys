import { useQuery, useQueryClient } from '@tanstack/react-query';
import { BellIcon } from 'lucide-react';
import { useEffect } from 'react';
import { inboxPendingQuery, inboxQueryKey } from '@/entities/approval';
import { useErroredThreads } from '@/features/desk';
import { useUnreadNotifications } from '@/features/manage-inbox/model/use-notifications';
import { watchApprovalEvents } from '@/shared/api/events';
import { useOrgId } from '@/shared/config/location';
import { useStudioNavigation } from '@/shared/config/navigation';
import { cn } from '@/shared/lib/utils';
import { Button } from '@/shared/ui/button';

export function InboxBell({ className }: { className?: string }) {
  const orgId = useOrgId() ?? '';
  const { openInbox } = useStudioNavigation();
  const queryClient = useQueryClient();
  const { data } = useQuery(inboxPendingQuery(orgId));
  const erroredThreads = useErroredThreads(orgId ? [orgId] : []);
  const unreadNotifications = useUnreadNotifications(orgId);
  useEffect(() => {
    if (!orgId) {
      return;
    }
    return watchApprovalEvents((eventOrgId) => {
      if (eventOrgId === orgId) {
        void queryClient.invalidateQueries({ queryKey: [...inboxQueryKey, orgId] });
      }
    });
  }, [orgId, queryClient]);
  const count =
    (data?.items.length ?? 0) + erroredThreads.length + (unreadNotifications.data?.unread ?? 0);
  return (
    <Button
      variant="ghost"
      size="icon-sm"
      title="Inbox"
      aria-label={`Inbox, ${count} pending`}
      onClick={() => {
        openInbox();
      }}
      data-testid="inbox-bell"
      className={cn('relative text-muted-foreground', className)}
    >
      <BellIcon />
      {count > 0 ? (
        <span
          className="absolute -top-0.5 -right-0.5 flex h-3.5 min-w-3.5 items-center justify-center rounded-full bg-destructive px-0.5 font-medium text-[9px] text-white"
          data-testid="inbox-bell-count"
        >
          {count > 9 ? '9+' : count}
        </span>
      ) : null}
    </Button>
  );
}
