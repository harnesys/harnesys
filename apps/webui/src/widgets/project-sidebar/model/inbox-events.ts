import type { InboxItem, InboxItemKind, InboxStatus } from '@harnesys/contracts';
import type { Thread } from '@/entities/thread';
import { APPROVAL_ITEM_PREFIX, NOTIFICATION_ITEM_PREFIX } from '@/shared/api/inbox';
import { matchesSectionSearch } from './section-search.store';

export type InboxEventSectionKey = InboxItemKind | 'waiting' | 'error';
export type InboxSort = 'newest' | 'oldest';

export const INBOX_EVENT_SECTION_ORDER: readonly InboxEventSectionKey[] = [
  'error',
  'approval',
  'feed',
  'memory_promotion',
  'skill_update',
  'waiting',
  'workflow',
  'escalation',
  'mention',
  'assignment',
  'agent',
  'structure',
  'system',
];

export const INBOX_EVENT_SECTION_LABELS: Record<InboxEventSectionKey, string> = {
  error: 'Errors',
  approval: 'Approvals',
  feed: 'Feeds',
  memory_promotion: 'Memory promotions',
  skill_update: 'Skill updates',
  waiting: 'Waiting threads',
  workflow: 'Workflows',
  escalation: 'Escalations',
  mention: 'Mentions',
  assignment: 'Assignments',
  agent: 'Agent notices',
  structure: 'Structure',
  system: 'System',
};

export interface InboxArchiveTarget {
  kind: 'approval' | 'notification';
  id: string;
}

export function inboxItemArchiveTarget(
  item: Pick<InboxItem, 'id' | 'kind' | 'sourceKind' | 'sourceId'>,
): InboxArchiveTarget {
  if (item.kind === 'approval' || item.sourceKind === 'approval') {
    const id =
      item.sourceId ??
      (item.id.startsWith(APPROVAL_ITEM_PREFIX)
        ? item.id.slice(APPROVAL_ITEM_PREFIX.length)
        : item.id);
    return { kind: 'approval', id };
  }
  const id = item.id.startsWith(NOTIFICATION_ITEM_PREFIX)
    ? item.id.slice(NOTIFICATION_ITEM_PREFIX.length)
    : item.id;
  return { kind: 'notification', id };
}

export function isInboxItemArchived(item: InboxItem): boolean {
  return ((item as InboxItem & { archivedAt?: string | null }).archivedAt ?? null) !== null;
}

export interface InboxRowActions {
  archive: boolean;
  markRead: boolean;
  delete: boolean;
}

export function inboxRowActions(input: {
  kind: InboxItemKind;
  archived: boolean;
  unread: boolean;
}): InboxRowActions {
  if (input.kind === 'memory_promotion' || input.kind === 'skill_update') {
    return { archive: false, markRead: false, delete: false };
  }
  return {
    archive: true,
    markRead: !input.archived && input.unread,
    delete: input.archived && input.kind !== 'approval',
  };
}

export type InboxEventEntry =
  | {
      key: string;
      section: 'error' | 'waiting';
      timestamp: string;
      thread: Thread;
    }
  | {
      key: string;
      section: InboxItemKind;
      timestamp: string;
      item: InboxItem;
    };

export interface InboxEventInput {
  items: readonly InboxItem[];
  waitingThreads: readonly Thread[];
  errorThreads: readonly Thread[];
  status: InboxStatus;
}

export function inboxThreadSectionCounts(
  waitingThreads: readonly Thread[],
  errorThreads: readonly Thread[],
): { error: number; waiting: number } {
  const errorIds = new Set<string>();
  for (const thread of errorThreads) {
    if (thread.kind !== 'workflow') {
      errorIds.add(thread.id);
    }
  }
  const waitingIds = new Set<string>();
  for (const thread of waitingThreads) {
    if (thread.kind === 'workflow' || errorIds.has(thread.id)) {
      continue;
    }
    waitingIds.add(thread.id);
  }
  return { error: errorIds.size, waiting: waitingIds.size };
}

export function buildInboxEntries(input: InboxEventInput): InboxEventEntry[] {
  const entries: InboxEventEntry[] = [];
  const seenItems = new Set<string>();
  for (const item of input.items) {
    if (seenItems.has(item.id)) {
      continue;
    }
    seenItems.add(item.id);
    entries.push({
      key: `item:${item.id}`,
      section: item.kind,
      timestamp: item.createdAt,
      item,
    });
  }
  if (input.status !== 'unread') {
    return entries;
  }
  const errorIds = new Set<string>();
  for (const thread of input.errorThreads) {
    if (thread.kind === 'workflow' || errorIds.has(thread.id)) {
      continue;
    }
    errorIds.add(thread.id);
    entries.push({
      key: `error:${thread.id}`,
      section: 'error',
      timestamp: thread.updatedAt,
      thread,
    });
  }
  const seenWaiting = new Set<string>();
  for (const thread of input.waitingThreads) {
    if (thread.kind === 'workflow' || seenWaiting.has(thread.id) || errorIds.has(thread.id)) {
      continue;
    }
    seenWaiting.add(thread.id);
    entries.push({
      key: `waiting:${thread.id}`,
      section: 'waiting',
      timestamp: thread.updatedAt,
      thread,
    });
  }
  return entries;
}

export function matchesInboxEntry(
  entry: InboxEventEntry,
  query: string,
  agentNameOf: (thread: Thread) => string,
): boolean {
  if ('thread' in entry) {
    return matchesSectionSearch(query, entry.thread.title, agentNameOf(entry.thread));
  }
  const values = [
    entry.item.title,
    entry.item.text,
    ...entry.item.fields.flatMap((field) => [field.label, field.value]),
  ];
  return matchesSectionSearch(query, ...values);
}

export interface InboxEventGroup {
  section: InboxEventSectionKey;
  entries: InboxEventEntry[];
}

export function groupInboxEntries(
  entries: readonly InboxEventEntry[],
  hiddenKinds: readonly InboxEventSectionKey[],
  sort: InboxSort,
): InboxEventGroup[] {
  const grouped = new Map<InboxEventSectionKey, InboxEventEntry[]>();
  for (const entry of entries) {
    if (hiddenKinds.includes(entry.section)) {
      continue;
    }
    const bucket = grouped.get(entry.section);
    if (bucket) {
      bucket.push(entry);
    } else {
      grouped.set(entry.section, [entry]);
    }
  }
  const groups: InboxEventGroup[] = [];
  for (const section of INBOX_EVENT_SECTION_ORDER) {
    const bucket = grouped.get(section);
    if (!bucket || bucket.length === 0) {
      continue;
    }
    bucket.sort((left, right) => compareEntries(left, right, sort));
    groups.push({ section, entries: bucket });
  }
  return groups;
}

function compareEntries(left: InboxEventEntry, right: InboxEventEntry, sort: InboxSort): number {
  const time = right.timestamp.localeCompare(left.timestamp);
  const ordered = sort === 'newest' ? time : -time;
  return ordered || left.key.localeCompare(right.key);
}
