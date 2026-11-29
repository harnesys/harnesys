import type { NotificationField } from '@harnesys/contracts';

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
