import type { FeedEntry } from '@harnesys/contracts';

const EVENT_TYPE_LABELS: Record<string, string> = {
  'digest.daily': 'Daily digest',
  'user.post': 'Post',
  'agent.post': 'Agent report',
};

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const EVENT_TYPE_VALUE = /^([a-z][a-z0-9_]*(?:\.[a-z][a-z0-9_]*)+)\s+·\s+(.+)$/i;
const STATUS_PRIORITY_VALUE = /^(.+?)\s+·\s+(\d+)$/;

export function isOpaqueId(value: string): boolean {
  return UUID_PATTERN.test(value);
}

export function humanizeToken(value: string): string {
  const words = value.replace(/[._-]+/g, ' ').trim();
  if (words.length === 0) {
    return value;
  }
  return words.charAt(0).toUpperCase() + words.slice(1);
}

export function humanizeEventType(eventType: string): string {
  return EVENT_TYPE_LABELS[eventType] ?? humanizeToken(eventType);
}

export function entryMetricItems(entry: FeedEntry): Array<{ label: string; value: string }> {
  return entry.blocks.flatMap((block) => (block.type === 'metrics' ? block.items : []));
}

export function formatDigestFieldValue(
  value: string,
  kind: 'issues' | 'approvals' | 'failed' | 'completed' | 'other',
): string {
  if (kind === 'issues') {
    const statusPriority = STATUS_PRIORITY_VALUE.exec(value);
    if (statusPriority) {
      return `${humanizeToken(statusPriority[1] ?? '')} · P${statusPriority[2]}`;
    }
  }
  const eventValue = EVENT_TYPE_VALUE.exec(value);
  if (eventValue) {
    return `${humanizeEventType(eventValue[1] ?? '')} · ${eventValue[2]}`;
  }
  return value;
}
