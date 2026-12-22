import type { ApprovalStatus, InboxItem } from '@harnesys/contracts';
import { ArchiveIcon, ArchiveRestoreIcon, CheckIcon, Trash2Icon } from 'lucide-react';
import { statusLabel, statusTone } from '@/entities/approval';
import { INBOX_KIND_ICONS, INBOX_KIND_TONES } from '@/features/manage-inbox';
import { relativeTimeText } from '@/shared/lib/relative-time';
import { cn } from '@/shared/lib/utils';
import { Badge } from '@/shared/ui/badge';
import { inboxRowActions } from '../model/inbox-events';
import { SidebarCardAction } from './sidebar-card-action';
import { SidebarCardRow } from './sidebar-card-row';

const APPROVAL_STATUS_TONES: Record<ReturnType<typeof statusTone>, string> = {
  wait: 'bg-live/20 text-live',
  ok: 'bg-status-ok/20 text-status-ok',
  danger: 'bg-destructive/20 text-destructive',
  warn: 'bg-status-warn/20 text-status-warn',
  off: 'bg-muted text-muted-foreground',
};

export function InboxEventRow({
  item,
  dimmed,
  archived = false,
  markPending,
  approvalStatus,
  deletePending,
  archivePending = false,
  onOpen,
  onMarkRead,
  onDelete,
  onToggleArchive,
}: {
  item: InboxItem;
  approvalStatus?: ApprovalStatus | null;
  dimmed: boolean;
  archived?: boolean;
  markPending: boolean;
  deletePending: boolean;
  archivePending?: boolean;
  onOpen: () => void;
  onMarkRead: () => void;
  onDelete: () => void;
  onToggleArchive: () => void;
}) {
  const Icon = INBOX_KIND_ICONS[item.kind];
  const tone = INBOX_KIND_TONES[item.kind];
  const leadingTone = approvalStatus
    ? APPROVAL_STATUS_TONES[statusTone(approvalStatus)]
    : tone.icon;
  const approvalLabel = approvalStatus ? statusLabel(approvalStatus) : null;
  const unread = item.kind !== 'approval' && !item.readOnly && item.readAt === null;
  const fieldsSummary = item.fields.map((field) => `${field.label}: ${field.value}`).join(' · ');
  const meta =
    item.kind === 'approval'
      ? 'Review and decide'
      : item.text || fieldsSummary || (item.readOnly ? 'Org notice' : '');
  const rowActions = inboxRowActions({ kind: item.kind, archived, unread });
  const actionsCount =
    Number(rowActions.archive) + Number(rowActions.markRead) + Number(rowActions.delete);
  return (
    <SidebarCardRow
      testId={`inbox-item-${item.id}`}
      selected={false}
      archived={dimmed || archived}
      unread={unread}
      leading={
        <span
          title={approvalLabel ?? undefined}
          className={cn(
            'inline-flex size-7 shrink-0 items-center justify-center rounded-lg',
            leadingTone,
          )}
        >
          <Icon className="size-3.5" aria-hidden />
          {approvalLabel ? <span className="sr-only">{approvalLabel}</span> : null}
        </span>
      }
      title={item.title}
      meta={meta}
      metaRight={
        <span className="shrink-0 text-[10px] text-muted-foreground tabular-nums">
          {relativeTimeText(item.createdAt)}
        </span>
      }
      tags={
        item.readOnly ? (
          <Badge variant="outline" className="shrink-0 px-1 text-[9px] leading-4">
            Org
          </Badge>
        ) : null
      }
      tooltip={meta || item.title}
      actionsCount={actionsCount}
      actions={
        <>
          {rowActions.archive ? (
            <SidebarCardAction
              label={archived ? 'Restore item' : 'Archive item'}
              icon={archived ? <ArchiveRestoreIcon /> : <ArchiveIcon />}
              disabled={archivePending}
              data-testid={
                archived ? `inbox-item-restore-${item.id}` : `inbox-item-archive-${item.id}`
              }
              onClick={(event) => {
                event.stopPropagation();
                onToggleArchive();
              }}
            />
          ) : null}
          {rowActions.markRead ? (
            <SidebarCardAction
              label="Mark read"
              icon={<CheckIcon />}
              disabled={markPending}
              data-testid={`inbox-item-read-${item.id}`}
              onClick={(event) => {
                event.stopPropagation();
                onMarkRead();
              }}
            />
          ) : null}
          {rowActions.delete ? (
            <SidebarCardAction
              label="Delete notification"
              icon={<Trash2Icon />}
              destructive
              disabled={deletePending}
              data-testid={`inbox-item-delete-${item.id}`}
              onClick={(event) => {
                event.stopPropagation();
                onDelete();
              }}
            />
          ) : null}
        </>
      }
      onClick={onOpen}
    />
  );
}
