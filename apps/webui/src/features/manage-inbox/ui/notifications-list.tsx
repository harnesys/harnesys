import type { NotificationRecord } from '@harnesys/contracts';
import { useOrgId } from '@/shared/config/location';
import { relativeTimeText } from '@/shared/lib/relative-time';
import { Button } from '@/shared/ui/button';
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from '@/shared/ui/empty';
import { Skeleton } from '@/shared/ui/skeleton';
import { useInboxNotifications, useMarkNotificationRead } from '../model/use-notifications';

export function NotificationsList() {
  const orgId = useOrgId() ?? '';
  const notifications = useInboxNotifications(orgId);
  if (notifications.isPending) {
    return (
      <div className="flex flex-col gap-3" data-testid="notifications-loading">
        {[0, 1, 2].map((index) => (
          <Skeleton key={index} className="h-24 rounded-lg" />
        ))}
      </div>
    );
  }
  const items = notifications.data?.items ?? [];
  if (items.length === 0) {
    return (
      <Empty>
        <EmptyHeader>
          <EmptyTitle>No notifications</EmptyTitle>
          <EmptyDescription>Notify-target subscriptions that fire land here.</EmptyDescription>
        </EmptyHeader>
      </Empty>
    );
  }
  return (
    <div className="flex flex-col gap-3">
      {items.map((notification) => (
        <NotificationCard key={notification.id} notification={notification} orgId={orgId} />
      ))}
    </div>
  );
}

function NotificationCard({
  notification,
  orgId,
}: {
  notification: NotificationRecord;
  orgId: string;
}) {
  const markRead = useMarkNotificationRead(orgId);
  const unread = notification.readAt === null;
  return (
    <article
      className="flex flex-col gap-2 rounded-lg border bg-card p-4"
      data-testid={`notification-card-${notification.id}`}
    >
      <header className="flex items-center gap-2">
        {unread ? (
          <span
            role="img"
            aria-label="Unread"
            className="size-2 shrink-0 rounded-full bg-live"
            data-testid={`notification-unread-${notification.id}`}
          />
        ) : null}
        <span className="min-w-0 flex-1 truncate font-medium text-sm">{notification.title}</span>
        <span className="shrink-0 text-muted-foreground text-xs">
          {relativeTimeText(notification.createdAt)}
        </span>
      </header>
      {notification.text ? (
        <p className="break-words text-muted-foreground text-xs leading-snug">
          {notification.text}
        </p>
      ) : null}
      {notification.fields.length > 0 ? (
        <dl className="flex flex-col gap-1 rounded-md bg-muted/50 px-2.5 py-2">
          {notification.fields.map((field) => (
            <div key={field.label} className="flex min-w-0 items-baseline gap-2 text-xs">
              <dt className="shrink-0 text-muted-foreground">{field.label}</dt>
              <dd className="min-w-0 truncate font-mono">
                {field.href ? (
                  <a href={field.href} className="underline-offset-2 hover:underline">
                    {field.value}
                  </a>
                ) : (
                  field.value
                )}
              </dd>
            </div>
          ))}
        </dl>
      ) : null}
      {unread ? (
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="self-start"
          disabled={markRead.isPending}
          onClick={() => markRead.mutate(notification.id)}
          data-testid={`notification-read-${notification.id}`}
        >
          Mark read
        </Button>
      ) : null}
    </article>
  );
}
