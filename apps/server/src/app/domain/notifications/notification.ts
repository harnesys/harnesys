import type {
  NotificationField,
  NotificationKind,
  NotificationSourceKind,
} from '@harnesys/contracts';
import { PLATFORM_TRIGGER_OWNER } from '@harnesys/contracts';

export type {
  NotificationKind,
  NotificationSourceKind,
} from '@harnesys/contracts';

export const NOTIFICATION_LIST_DEFAULT_LIMIT = 50;
export const NOTIFICATION_LIST_MAX_LIMIT = 500;
export const NOTIFICATION_INBOX_DEFAULT_LIMIT = 50;
export const NOTIFICATION_INBOX_MAX_LIMIT = 200;
export const NOTIFICATION_FANOUT_MAX_RECIPIENTS = 50;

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
  recipientActorId: string | null;
  kind: NotificationKind;
  sourceKind: NotificationSourceKind | null;
  sourceId: string | null;
  deliveredAt: string | null;
  archivedAt: string | null;
}

export interface NotificationAppendInput {
  channel: string;
  title: string;
  text: string;
  fields: NotificationField[];
  instanceId: string | null;
  recipientActorId?: string | null;
  kind?: NotificationKind;
  sourceKind?: NotificationSourceKind | null;
  sourceId?: string | null;
  dedupeKey?: string | null;
}

export interface NotificationAppendResult {
  record: NotificationRecord;
  created: boolean;
}

export interface NotificationListFilter {
  unread?: boolean;
  limit?: number;
  kind?: NotificationKind;
  cursor?: NotificationCursor;
  /** true: only archived rows; false/undefined: only active (non-archived) rows. */
  archived?: boolean;
}

export interface NotificationCursor {
  createdAt: string;
  id: string;
}

export interface NotificationUnreadSummary {
  unread: number;
  assignments: number;
  mentions: number;
}
