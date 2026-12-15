import type { InboxItem } from '@harnesys/contracts';
import { CheckIcon, Trash2Icon } from 'lucide-react';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { useNavigate } from 'react-router';
import { useOrgId } from '@/shared/config/location';
import { relativeTimeText } from '@/shared/lib/relative-time';
import { Button } from '@/shared/ui/button';
import { Markdown } from '@/shared/ui/markdown';
import { INBOX_KIND_ICONS, INBOX_KIND_TONES, inboxKindLabel } from '../model/inbox-kind';
import { inboxItemHasSubject, openInboxItemSubject } from '../model/inbox-subjects';
import { useDeleteInboxNotification, useMarkInboxRead } from '../model/use-inbox-items';
import {
  InboxDetailFields,
  InboxDetailHeader,
  InboxDetailShell,
  InboxDetailStatus,
} from './inbox-detail-shell';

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
  const remove = useDeleteInboxNotification();
  const [read, setRead] = useState(item.readAt !== null);
  const Icon = INBOX_KIND_ICONS[item.kind];
  const tone = INBOX_KIND_TONES[item.kind];
  const unread = item.kind !== 'approval' && !item.readOnly && !read;
  const canOpen = inboxItemHasSubject(item);
  const deletable = item.kind !== 'approval';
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
  let statusNode: ReactNode = null;
  if (unread) {
    statusNode = <InboxDetailStatus tone="live">Unread</InboxDetailStatus>;
  } else if (item.readOnly) {
    statusNode = <InboxDetailStatus>Shared with organization</InboxDetailStatus>;
  }
  const footer =
    unread || canOpen || deletable ? (
      <div className="flex flex-wrap items-center justify-end gap-2">
        {deletable ? (
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="text-destructive"
            disabled={remove.isPending}
            onClick={() => {
              remove.mutate(item.id, {
                onSuccess: onClose,
              });
            }}
            data-testid={`inbox-detail-delete-${item.id}`}
          >
            <Trash2Icon data-icon="inline-start" />
            Delete
          </Button>
        ) : null}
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
            <CheckIcon data-icon="inline-start" />
            Mark read
          </Button>
        ) : null}
        {canOpen ? (
          <Button type="button" size="sm" onClick={open} data-testid="inbox-event-open">
            {openLabelOf(item)}
          </Button>
        ) : null}
      </div>
    ) : undefined;
  return (
    <InboxDetailShell footer={footer}>
      <InboxDetailHeader
        icon={Icon}
        iconClassName={tone.icon}
        label={inboxKindLabel(item.kind)}
        status={statusNode}
        title={item.title}
        meta={<span className="tabular-nums">{relativeTimeText(item.createdAt)}</span>}
      />
      <div className="mt-5 flex flex-col gap-4">
        {item.text.trim() ? (
          <Markdown
            text={item.text}
            className="px-0 text-[13.5px] text-foreground/90 leading-relaxed"
          />
        ) : null}
        {item.fields.length > 0 ? (
          <div data-testid="inbox-event-fields">
            <InboxDetailFields fields={item.fields} />
          </div>
        ) : null}
      </div>
    </InboxDetailShell>
  );
}
