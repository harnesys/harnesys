import type { MessageQuote } from '@harnesys/contracts';
import type { Attachment } from 'harnesys';
import type { QueuedThreadMessage } from '../../domain/thread/thread-message-queue.ts';

export type { QueuedThreadMessage } from '../../domain/thread/thread-message-queue.ts';

export interface QueueJoinRow {
  item_id: string;
  thread_id: string;
  thread_seq: number | null;
  target_agent_id: string | null;
  target_run_id: string | null;
  text: string | null;
  attachments: string | null;
  origin: string | null;
  client_event_id: string | null;
  mode: string | null;
  quote: string | null;
  mentioned_actor_ids: string | null;
  queued_at: string;
  delivered_at: string | null;
  event_metadata: string | null;
}

export function mapQueueRow(row: QueueJoinRow): QueuedThreadMessage {
  const meta = parseMetadata(row.event_metadata);
  const attachments = row.attachments ?? meta.attachments;
  return {
    itemId: row.item_id,
    threadId: row.thread_id,
    threadSeq: row.thread_seq ?? null,
    targetAgentId: row.target_agent_id ?? null,
    targetRunId: row.target_run_id ?? null,
    text: row.text ?? (typeof meta.text === 'string' ? meta.text : ''),
    attachments: parseAttachments(attachments),
    origin: row.origin ?? (typeof meta.origin === 'string' ? meta.origin : null),
    clientEventId:
      row.client_event_id ?? (typeof meta.clientEventId === 'string' ? meta.clientEventId : null),
    mode: row.mode ?? (typeof meta.mode === 'string' ? meta.mode : null),
    quote: parseQuote(row.quote) ?? parseQuote(meta.quote),
    mentionedActorIds: parseMentionIds(row.mentioned_actor_ids ?? meta.mentionedActorIds),
    queuedAt: row.queued_at,
    deliveredAt: row.delivered_at ?? null,
  };
}

function parseQuote(raw: string | unknown | null): MessageQuote | null {
  let value: unknown = raw;
  if (typeof raw === 'string') {
    try {
      value = JSON.parse(raw);
    } catch {
      return null;
    }
  }
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return null;
  }
  const record = value as Record<string, unknown>;
  const threadSeq = record.threadSeq;
  const author = record.author;
  const text = record.text;
  if (typeof threadSeq !== 'number' || typeof author !== 'string' || typeof text !== 'string') {
    return null;
  }
  return { threadSeq, author, text };
}

function parseMetadata(raw: string | null): Record<string, unknown> {
  if (!raw) {
    return {};
  }
  try {
    const parsed: unknown = JSON.parse(raw);
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : {};
  } catch {
    return {};
  }
}

function parseMentionIds(raw: unknown): string[] {
  if (Array.isArray(raw)) {
    return raw.filter((item): item is string => typeof item === 'string');
  }
  if (typeof raw !== 'string') {
    return [];
  }
  try {
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed)
      ? parsed.filter((item): item is string => typeof item === 'string')
      : [];
  } catch {
    return [];
  }
}

function parseAttachments(raw: unknown): Attachment[] | null {
  if (Array.isArray(raw)) {
    return raw as Attachment[];
  }
  if (typeof raw !== 'string') {
    return null;
  }
  try {
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as Attachment[]) : null;
  } catch {
    return null;
  }
}
