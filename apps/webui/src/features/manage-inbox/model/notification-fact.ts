import type { NotificationField } from '@harnesys/contracts';

const UUID_VALUE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ID_LABEL = /(?:^|\.)id$|Id$/;
const ISO_TIMESTAMP = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z$/;

export type NotificationStatusTone = 'ok' | 'info' | 'warn' | 'danger' | 'idle';

export function isUuidText(value: string): boolean {
  return UUID_VALUE.test(value.trim());
}

export function isIsoTimestampText(value: string): boolean {
  return ISO_TIMESTAMP.test(value.trim());
}

export function isTechnicalNotificationField(field: NotificationField): boolean {
  if (field.href) {
    return false;
  }
  const value = field.value.trim();
  if (ID_LABEL.test(field.label) || UUID_VALUE.test(value)) {
    return true;
  }
  return isIsoTimestampText(value);
}

export function shortTechnicalValue(value: string): string {
  const trimmed = value.trim();
  if (UUID_VALUE.test(trimmed)) {
    return `${trimmed.slice(0, 8)}…`;
  }
  return trimmed;
}

export function formatStatusKey(value: string): string {
  const normalized = value.trim().replace(/[_-]+/g, ' ');
  if (normalized.length === 0) {
    return '—';
  }
  return normalized.charAt(0).toUpperCase() + normalized.slice(1);
}

export function notificationStatusTone(value: string): NotificationStatusTone {
  const key = value.trim().toLowerCase();
  if (['done', 'completed', 'closed', 'resolved', 'approved', 'passed'].includes(key)) {
    return 'ok';
  }
  if (['failed', 'error', 'blocked', 'rejected', 'denied'].includes(key)) {
    return 'danger';
  }
  if (['waiting', 'pending', 'review', 'in_review', 'overdue', 'stalled'].includes(key)) {
    return 'warn';
  }
  if (['in_progress', 'running', 'active', 'started'].includes(key)) {
    return 'info';
  }
  return 'idle';
}
