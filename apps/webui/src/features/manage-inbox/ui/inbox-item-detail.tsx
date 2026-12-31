import type { InboxItem } from '@harnesys/contracts';
import { ArrowUpRightIcon, CheckIcon, Trash2Icon } from 'lucide-react';
import type { ReactNode } from 'react';
import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router';
import { useOrgTimeZone } from '@/features/switch-org/org-time-zone';
import { useOrgId } from '@/shared/config/location';
import { formatDayTime } from '@/shared/lib/format-clock';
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
import { MemoryPromotionHost } from './memory-promotion-host';
import { SkillUpdateHost } from './skill-update-host';
import { WorkflowHumanTaskHost } from './workflow-human-task-host';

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
  if (item.sourceKind === 'workflow_run') {
    return 'Open run';
  }
  if (item.sourceKind === 'feed') {
    return 'Open feed';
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
  const timeZone = useOrgTimeZone();
  const markRead = useMarkInboxRead();
  const remove = useDeleteInboxNotification();
  const [read, setRead] = useState(item.readAt !== null);
  const autoMarkedRef = useRef(false);
  const shouldAutoMarkFeed = item.kind === 'feed' && !item.readOnly && item.readAt === null;
  useEffect(() => {
    if (!shouldAutoMarkFeed || autoMarkedRef.current) {
      return;
    }
    autoMarkedRef.current = true;
    markRead.mutate(item.id, {
      onSuccess: () => setRead(true),
    });
  }, [shouldAutoMarkFeed, item.id, markRead]);
  const Icon = INBOX_KIND_ICONS[item.kind];
  const tone = INBOX_KIND_TONES[item.kind];
  const isMemoryPromotion = item.kind === 'memory_promotion';
  const isSkillUpdate = item.kind === 'skill_update';
  const isReviewItem = isMemoryPromotion || isSkillUpdate;
  const unread = item.kind !== 'approval' && !isReviewItem && !item.readOnly && !read;
  const canOpen = !isSkillUpdate && inboxItemHasSubject(item);
  const deletable = item.kind !== 'approval' && !isReviewItem;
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
    statusNode = <InboxDetailStatus tone="muted">Shared with organization</InboxDetailStatus>;
  }
  const footer =
    unread || canOpen || deletable ? (
      <div className="flex flex-wrap items-center gap-2">
        {deletable ? (
          <Button
            type="button"
            variant="destructive"
            size="sm"
            disabled={remove.isPending}
            onClick={() => {
              remove.mutate(item.id, {
                onSuccess: onClose,
              });
            }}
            data-testid={`inbox-detail-delete-${item.id}`}
          >
            <Trash2Icon />
            Delete
          </Button>
        ) : null}
        <div className="ml-auto flex flex-wrap items-center gap-2">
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
              <ArrowUpRightIcon data-icon="inline-end" />
            </Button>
          ) : null}
        </div>
      </div>
    ) : undefined;
  return (
    <InboxDetailShell
      header={
        <InboxDetailHeader
          icon={Icon}
          iconClassName={tone.icon}
          label={inboxKindLabel(item.kind)}
          status={statusNode}
          title={item.title}
          meta={
            <time
              dateTime={item.createdAt}
              title={formatDayTime(item.createdAt, timeZone)}
              className="tabular-nums"
            >
              {relativeTimeText(item.createdAt)}
            </time>
          }
        />
      }
      footer={footer}
    >
      <div className="flex flex-col gap-5">
        <WorkflowHumanTaskHost orgId={orgId} item={item} />
        {isMemoryPromotion ? (
          <MemoryPromotionHost orgId={orgId} item={item} onClose={onClose} />
        ) : null}
        {isSkillUpdate ? (
          <SkillUpdateHost
            orgId={orgId}
            proposalId={item.sourceId ?? item.id.slice('skill_update:'.length)}
            onClose={onClose}
          />
        ) : null}
        {!isReviewItem && item.text.trim() ? (
          <div className="max-h-64 overflow-auto pr-1">
            <Markdown
              text={item.text}
              className="px-0 text-[13.5px] text-foreground/90 leading-relaxed"
            />
          </div>
        ) : null}
        {!isReviewItem && item.fields.length > 0 ? (
          <div data-testid="inbox-event-fields">
            <InboxDetailFields fields={item.fields} />
          </div>
        ) : null}
      </div>
    </InboxDetailShell>
  );
}
