import type { NotificationField } from '@harnesys/contracts';
import { PLATFORM_TRIGGER_OWNER } from '@harnesys/contracts';

export const NOTIFICATION_LIST_DEFAULT_LIMIT = 50;
export const NOTIFICATION_LIST_MAX_LIMIT = 500;

export const INBOX_CHANNEL = 'inbox';
export const INBOX_CHANNEL_OWNER = PLATFORM_TRIGGER_OWNER;

export interface NotificationRecord {
  id: string;
  orgId: string;
  channel: string;
  title: string;
  text: string;
  fields: NotificationField[];
  readAt: string | null;
  createdAt: string;
  instanceId: string | null;
}

export interface NotificationAppendInput {
  channel: string;
  title: string;
  text: string;
  fields: NotificationField[];
  instanceId: string | null;
}

export interface NotificationListFilter {
  unread?: boolean;
  limit?: number;
}
