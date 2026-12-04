import type { NotificationField } from '@harnesys/contracts';

export interface NotificationDispatchInput {
  orgId: string;
  instanceId: string;
  channel: string;
  recipient: Record<string, string>;
  recipientActorIds?: readonly string[];
  deliveryKey?: string;
  title: string;
  text: string;
  fields: NotificationField[];
  event: { name: string; occurredAt: string };
}

export abstract class NotificationDispatchPort {
  abstract deliver(input: NotificationDispatchInput): Promise<'notified' | 'failed'>;
}
