import { BellIcon } from 'lucide-react';
import { useErroredThreads } from '@/features/desk';
import { useInboxUnread } from '@/features/manage-inbox/model/use-inbox-items';
import { useOrgId } from '@/shared/config/location';
import { useStudioNavigation } from '@/shared/config/navigation';
import { cn } from '@/shared/lib/utils';
import { Button } from '@/shared/ui/button';

export function InboxBell({ className }: { className?: string }) {
  const orgId = useOrgId() ?? '';
  const { openInbox } = useStudioNavigation();
  const unread = useInboxUnread(orgId);
  const erroredThreads = useErroredThreads(orgId ? [orgId] : []);
  const count = (unread.data?.unread ?? 0) + erroredThreads.length;
  return (
    <Button
      variant="ghost"
      size="icon-sm"
      title="Inbox"
      aria-label={`Inbox, ${count} unread`}
      onClick={() => {
        openInbox();
      }}
      data-testid="inbox-bell"
      className={cn('relative text-muted-foreground', className)}
    >
      <BellIcon />
      {count > 0 ? (
        <span
          className={cn(
            'absolute -top-0.5 -right-0.5 flex h-3.5 min-w-3.5 items-center justify-center rounded-full px-0.5 font-medium text-[9px]',
            erroredThreads.length > 0
              ? 'bg-destructive text-white'
              : 'bg-sidebar-foreground text-sidebar',
          )}
          data-testid="inbox-bell-count"
        >
          {count > 9 ? '9+' : count}
        </span>
      ) : null}
    </Button>
  );
}
