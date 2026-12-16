import { DomainException } from '@harnesys/brix';
import type { UserDeliveryConfigIssue } from './user-delivery-config.ts';

export class NotificationChannelNotFound extends DomainException {
  constructor(kind: string) {
    super(
      'NOTIFICATION_CHANNEL_NOT_FOUND',
      `Notification channel not found: ${kind}`,
      { kind },
      404,
    );
  }
}

export class NotificationChannelConfigInvalid extends DomainException {
  constructor(kind: string, issues: readonly UserDeliveryConfigIssue[]) {
    super(
      'NOTIFICATION_CHANNEL_CONFIG_INVALID',
      `Notification channel config is invalid for ${kind}`,
      { kind, issues },
      422,
    );
  }
}

export class PushSubscriptionInvalid extends DomainException {
  constructor(message: string, details?: Record<string, unknown>) {
    super('PUSH_SUBSCRIPTION_INVALID', message, details, 422);
  }
}

export class PushSubscriptionRotationInvalid extends DomainException {
  constructor() {
    super(
      'PUSH_SUBSCRIPTION_ROTATION_INVALID',
      'Push subscription rotation failed',
      undefined,
      404,
    );
  }
}

export class PushSubscriptionNotFound extends DomainException {
  constructor(endpoint: string) {
    super(
      'PUSH_SUBSCRIPTION_NOT_FOUND',
      'Push subscription not found for the current user',
      { endpoint },
      404,
    );
  }
}
