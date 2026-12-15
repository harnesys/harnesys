import type { InboxItem, NotificationRecord } from '@harnesys/contracts';
import { NOTIFICATION_ITEM_PREFIX } from '@/shared/api/inbox';
import type { DialogComponentProps } from '@/shared/services/overlay';
import { dialog } from '@/shared/services/overlay';
import { inboxKindLabel } from '../model/inbox-kind';
import { approvalIdOfItem } from '../model/inbox-subjects';
import { InboxApprovalDetail } from './inbox-approval-detail';
import { InboxItemDetail } from './inbox-item-detail';

export type InboxEventDialogData =
  | { kind: 'item'; item: InboxItem }
  | { kind: 'approval'; approvalId: string; fallbackTitle?: string };

function dialogTitle(data: InboxEventDialogData): string {
  if (data.kind === 'approval') {
    return 'Approval';
  }
  return data.item.kind === 'approval' ? 'Approval' : inboxKindLabel(data.item.kind);
}

export function openInboxEventDialog(item: InboxItem): void {
  if (item.kind === 'approval') {
    openApprovalDialog(approvalIdOfItem(item), item.title);
    return;
  }
  const data: InboxEventDialogData = { kind: 'item', item };
  void dialog.open(InboxEventDialog, {
    title: dialogTitle(data),
    data,
    className: 'sm:max-w-xl',
    testId: 'inbox-event-dialog',
  });
}

export function openApprovalDialog(approvalId: string, fallbackTitle?: string): void {
  const data: InboxEventDialogData = { kind: 'approval', approvalId, fallbackTitle };
  void dialog.open(InboxEventDialog, {
    title: dialogTitle(data),
    data,
    className: 'sm:max-w-xl',
    testId: 'inbox-event-dialog',
  });
}

export function openNotificationDialog(notification: NotificationRecord): void {
  openInboxEventDialog({
    id: `${NOTIFICATION_ITEM_PREFIX}${notification.id}`,
    kind: notification.kind,
    title: notification.title,
    text: notification.text,
    fields: notification.fields,
    sourceKind: notification.sourceKind,
    sourceId: notification.sourceId,
    actorId: notification.recipientActorId,
    readAt: notification.readAt,
    deliveredAt: notification.deliveredAt,
    createdAt: notification.createdAt,
    readOnly: notification.recipientActorId === null,
  });
}

export function InboxEventDialog({
  data,
  onResolve,
}: DialogComponentProps<void, InboxEventDialogData>) {
  if (!data) {
    return null;
  }
  const close = () => {
    onResolve?.();
  };
  if (data.kind === 'approval') {
    return <InboxApprovalDetail approvalId={data.approvalId} fallbackTitle={data.fallbackTitle} />;
  }
  return (
    <InboxItemDetail
      item={data.item}
      onClose={close}
      onOpenApproval={(approvalId) => {
        openApprovalDialog(approvalId);
      }}
    />
  );
}
