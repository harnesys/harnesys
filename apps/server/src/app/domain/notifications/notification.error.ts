import { DomainException } from '@harnesys/brix';

export class NotificationNotFound extends DomainException {
  constructor(notificationId: string) {
    super(
      'NOTIFICATION_NOT_FOUND',
      `Notification not found: ${notificationId}`,
      { notificationId },
      404,
    );
  }
}

export class InboxItemNotFound extends DomainException {
  constructor(itemId: string) {
    super(
      'INBOX_ITEM_NOT_FOUND',
      `Inbox item not found: ${itemId}. Only your own notifications can be marked read; org notices are shared and cannot be marked read individually`,
      { itemId },
      404,
    );
  }
}

export class NotificationTargetUnresolved extends DomainException {
  constructor(reason: string, details?: unknown) {
    super('NOTIFICATION_TARGET_UNRESOLVED', reason, details, 422);
  }
}
