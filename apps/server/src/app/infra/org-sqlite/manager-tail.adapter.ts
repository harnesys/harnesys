import { Injectable } from '@harnesys/brix';
import type { ManagerThreadTailItem, SessionEvent } from 'harnesys';
import { STREAM_DELTA_EVENT_TYPES } from '../../domain/events/stream-delta-event-types.ts';
import { ManagerTailPort } from '../../domain/manager/manager-tail.port.ts';
import { PersistenceProvider } from '../persistence/persistence-provider.ts';
import { rowToEvent } from '../runtime/sqlite-thread-truncate.ts';
import { kyselyExecutorFor } from './org-sqlite-session.ts';

const PREVIEW_MAX_CHARS = 200;
const PREVIEW_TEXT_FIELDS: readonly string[] = ['text', 'message', 'prompt', 'summary', 'reason'];

const TAIL_COLUMNS = [
  'thread_id',
  'thread_seq',
  'run_id',
  'seq',
  'type',
  'timestamp',
  'metadata',
  'conversational',
] as const;

interface TailRow {
  thread_id: string;
  thread_seq: number;
  run_id: string | null;
  seq: number | null;
  type: string;
  timestamp: number;
  metadata: string | null;
  conversational: number;
}

@Injectable()
export class ManagerTailAdapter extends ManagerTailPort {
  constructor(private readonly provider: PersistenceProvider) {
    super();
  }

  async tail(orgId: string, threadId: string, limit: number): Promise<ManagerThreadTailItem[]> {
    const session = await this.provider.openOrg(orgId);
    const rows = (await kyselyExecutorFor(orgId, session)
      .selectFrom('run_events')
      .select(TAIL_COLUMNS)
      .where('org_id', '=', orgId)
      .where('thread_id', '=', threadId)
      .where('type', 'not in', [...STREAM_DELTA_EVENT_TYPES])
      .orderBy('timestamp', 'desc')
      .orderBy('seq', 'desc')
      .limit(Math.min(4 * limit, 2000))
      .execute()) as TailRow[];
    const collapsed = collapseSettledToolRequests(rows).map(rowToItem).reverse();
    return collapsed.slice(Math.max(0, collapsed.length - limit));
  }
}

const TOOL_EVENT_TYPE = 'tool';
const SETTLED_TOOL_PHASES: readonly string[] = ['completed', 'failed'];

function collapseSettledToolRequests(rows: TailRow[]): TailRow[] {
  const settled = new Set<string>();
  for (const row of rows) {
    if (row.type !== TOOL_EVENT_TYPE) {
      continue;
    }
    const meta = metaOf(row);
    const phase = typeof meta?.phase === 'string' ? meta.phase : '';
    const key = meta === null ? null : toolCallKey(row.run_id, meta);
    if (key !== null && SETTLED_TOOL_PHASES.includes(phase)) {
      settled.add(key);
    }
  }
  return rows.filter((row) => {
    if (row.type !== TOOL_EVENT_TYPE) {
      return true;
    }
    const meta = metaOf(row);
    const phase = typeof meta?.phase === 'string' ? meta.phase : '';
    if (phase === 'streaming') {
      return false;
    }
    if (phase === '') {
      return true;
    }
    if (SETTLED_TOOL_PHASES.includes(phase)) {
      return true;
    }
    const key = meta === null ? null : toolCallKey(row.run_id, meta);
    return key === null || !settled.has(key);
  });
}

function metaOf(row: TailRow): Record<string, unknown> | null {
  try {
    return row.metadata ? (JSON.parse(row.metadata) as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

function toolCallKey(runId: string | null, meta: Record<string, unknown>): string | null {
  const id = meta.toolCallId;
  return typeof id === 'string' && id !== '' ? `${runId ?? ''}:${id}` : null;
}

function rowToItem(row: TailRow): ManagerThreadTailItem {
  return {
    seq: row.seq ?? row.thread_seq,
    runId: row.run_id ?? '',
    kind: row.type,
    at: new Date(row.timestamp).toISOString(),
    preview: previewOf(
      rowToEvent({
        metadata: row.metadata,
        type: row.type,
        seq: row.seq,
        runId: row.run_id,
        threadSeq: row.thread_seq,
        conversational: row.conversational,
      }),
    ),
  };
}

function previewOf(event: SessionEvent): string | null {
  const record: Record<string, unknown> = { ...event };
  for (const field of PREVIEW_TEXT_FIELDS) {
    const value = record[field];
    if (typeof value === 'string' && value.trim() !== '') {
      return value.slice(0, PREVIEW_MAX_CHARS);
    }
  }
  if (event.type === 'tool' && typeof event.name === 'string') {
    return event.name.slice(0, PREVIEW_MAX_CHARS);
  }
  return null;
}
