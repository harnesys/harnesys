import type { InboxItem } from '@harnesys/contracts';
import { useState } from 'react';
import { useNavigate } from 'react-router';
import { useOrgId } from '@/shared/config/location';
import { relativeTimeText } from '@/shared/lib/relative-time';
import { cn } from '@/shared/lib/utils';
import { Badge } from '@/shared/ui/badge';
import { Button } from '@/shared/ui/button';
import { INBOX_KIND_ICONS, INBOX_KIND_TONES, inboxKindLabel } from '../model/inbox-kind';
import { inboxItemHasSubject, openInboxItemSubject } from '../model/inbox-subjects';
import { useMarkInboxRead } from '../model/use-inbox-items';
import { InboxFieldChip } from './inbox-field-chip';

function openLabelOf(item: InboxItem): string {
  if (item.sourceKind === 'issue') {
    return 'Open issue';
  }
  if (item.sourceKind === 'thread') {
    return 'Open thread';
  }
  if (item.sourceKind === 'approval') {
    return 'Review approval';
  }
  return 'Open';
}

export function InboxItemDetail({
  item,
  onClose,
  onOpenApproval,
}: {
  item: InboxItem;
  onClose: () => void;
  onOpenApproval: (approvalId: string) => void;
}) {
  const orgId = useOrgId() ?? '';
  const navigate = useNavigate();
  const markRead = useMarkInboxRead();
  const [read, setRead] = useState(item.readAt !== null);
  const Icon = INBOX_KIND_ICONS[item.kind];
  const tone = INBOX_KIND_TONES[item.kind];
  const unread = item.kind !== 'approval' && !item.readOnly && !read;
  const canOpen = inboxItemHasSubject(item);
  const open = () => {
    if (item.sourceKind === 'approval' && item.sourceId !== null) {
      onOpenApproval(item.sourceId);
      return;
    }
    openInboxItemSubject(orgId, item, (to) => {
      void navigate(to);
    });
    onClose();
  };
  return (
    <article
      className={cn(
        'flex min-h-0 flex-col gap-3 overflow-y-auto rounded-lg border border-l-2 bg-card p-4 pl-5',
        tone.strip,
        !unread && 'opacity-85',
      )}
      data-testid={`inbox-event-detail-${item.id}`}
    >
      <header className="flex items-start gap-2.5">
        <span
          className={cn(
            'inline-flex size-7 shrink-0 items-center justify-center rounded-md',
            tone.icon,
          )}
        >
          <Icon className="size-4" aria-hidden />
        </span>
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          <h3
            className={cn(
              'break-words text-sm leading-snug',
              unread ? 'font-semibold text-foreground' : 'font-medium',
            )}
          >
            {item.title}
          </h3>
          <div className="flex flex-wrap items-center gap-1.5">
            <Badge variant="secondary" className={cn('border-transparent', tone.chip, tone.label)}>
              {inboxKindLabel(item.kind)}
            </Badge>
            <span className="text-muted-foreground text-xs tabular-nums">
              {relativeTimeText(item.createdAt)}
            </span>
          </div>
        </div>
        {unread ? (
          <span
            role="img"
            aria-label="Unread"
            className="mt-1.5 size-2 shrink-0 rounded-full bg-live"
          />
        ) : null}
      </header>
      {item.text ? (
        <p className="break-words text-foreground/85 text-sm leading-relaxed">{item.text}</p>
      ) : null}
      {item.fields.length > 0 ? (
        <div className="flex flex-col gap-1.5" data-testid="inbox-event-fields">
          {item.fields.map((field) => (
            <InboxFieldChip
              key={field.label}
              label={field.label}
              value={field.value}
              href={field.href}
              className={tone.chip}
              labelClassName={tone.label}
            />
          ))}
        </div>
      ) : null}
      <footer className="flex flex-wrap items-center gap-2 border-t pt-3">
        {item.readOnly ? (
          <Badge variant="outline" title="Shared org notice — read-only">
            Org notice — read-only
          </Badge>
        ) : null}
        <div className="ml-auto flex items-center gap-1.5">
          {unread ? (
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={markRead.isPending}
              onClick={() => {
                markRead.mutate(item.id, {
                  onSuccess: () => setRead(true),
                });
              }}
              data-testid={`inbox-detail-read-${item.id}`}
            >
              Mark read
            </Button>
          ) : null}
          {canOpen ? (
            <Button type="button" size="sm" onClick={open} data-testid="inbox-event-open">
              {openLabelOf(item)}
            </Button>
          ) : null}
        </div>
      </footer>
    </article>
  );
}
