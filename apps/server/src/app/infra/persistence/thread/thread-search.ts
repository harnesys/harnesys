import type { Kysely, Transaction } from 'kysely';
import { sql } from 'kysely';
import type {
  ThreadSearchHit,
  ThreadSearchRequest,
  ThreadSearchResult,
} from '../../../domain/thread/thread-search.port.ts';
import type { OrgSession } from '../persistence-provider.ts';
import type { OrgDB } from '../schema/org-db.ts';

type OrgExecutor = Kysely<OrgDB> | Transaction<OrgDB>;

interface SearchRow {
  thread_id: string;
  thread_seq: number;
  run_id: string | null;
  seq: number | null;
  type: string;
  metadata: string | null;
}

const DEFAULT_LIMIT = 20;
const MAX_LIMIT = 50;

export function threadSearchTokens(query: string): string[] {
  return query
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter((token) => token.length > 0);
}

export function sqliteThreadMatchQuery(tokens: readonly string[]): string | undefined {
  if (tokens.length === 0) {
    return undefined;
  }
  return tokens
    .map((token, index) => {
      const quoted = `"${token.replace(/"/g, '""')}"`;
      return index === tokens.length - 1 ? `${quoted}*` : quoted;
    })
    .join(' ');
}

export function postgresThreadTsQuery(tokens: readonly string[]): string | undefined {
  if (tokens.length === 0) {
    return undefined;
  }
  return tokens
    .map((token, index) => `${token}${index === tokens.length - 1 ? ':*' : ''}`)
    .join(' & ');
}

export interface SearchThreadEventsInput extends ThreadSearchRequest {
  executor: OrgExecutor;
  session: OrgSession;
  matchAllOnEmpty?: boolean;
}

export async function searchThreadEvents(
  input: SearchThreadEventsInput,
): Promise<ThreadSearchResult> {
  const tokens = threadSearchTokens(input.query);
  if (tokens.length === 0 && input.matchAllOnEmpty !== true) {
    return { hits: [], hasMore: false };
  }
  const limit = resolveLimit(input.limit);
  const rows =
    input.session.dialect === 'sqlite'
      ? await searchSqlite(input, tokens, limit + 1)
      : await searchPostgres(input, tokens, limit + 1);
  return {
    hits: rows.slice(0, limit).map(toHit),
    hasMore: rows.length > limit,
  };
}

function resolveLimit(limit: number | undefined): number {
  if (limit === undefined || !Number.isInteger(limit) || limit <= 0) {
    return DEFAULT_LIMIT;
  }
  return Math.min(limit, MAX_LIMIT);
}

async function searchSqlite(
  input: SearchThreadEventsInput,
  tokens: readonly string[],
  fetchLimit: number,
): Promise<SearchRow[]> {
  const match = sqliteThreadMatchQuery(tokens);
  const threadFilter =
    input.threadId !== undefined && input.threadId !== ''
      ? sql`AND e.thread_id = ${input.threadId}`
      : sql``;
  const conversationalFilter =
    input.conversationalOnly === true ? sql`AND e.conversational = 1` : sql``;
  const agentFilter =
    input.agentId !== undefined && input.agentId !== ''
      ? sql`AND json_extract(CASE WHEN json_valid(e.metadata) THEN e.metadata ELSE '{}' END, '$.agentId') = ${input.agentId}`
      : sql``;
  const visibleCte = visibleThreadsCte(input);
  const hiddenFilter =
    input.excludeHiddenThreads === true
      ? sql`AND e.thread_id IN (SELECT id FROM visible_threads)`
      : sql``;
  if (match === undefined) {
    const result = await sql<SearchRow>`
      ${visibleCte}
      SELECT e.thread_id AS thread_id, e.thread_seq AS thread_seq,
             e.run_id AS run_id, e.seq AS seq, e.type AS type, e.metadata AS metadata
      FROM run_events e
      WHERE e.org_id = ${input.orgId}
        ${threadFilter}
        ${conversationalFilter}
        ${agentFilter}
        ${hiddenFilter}
      ORDER BY e.timestamp DESC, e.thread_seq DESC
      LIMIT ${fetchLimit}
    `.execute(input.executor);
    return result.rows;
  }
  const result = await sql<SearchRow>`
    ${visibleCte}
    SELECT e.thread_id AS thread_id, e.thread_seq AS thread_seq,
           e.run_id AS run_id, e.seq AS seq, e.type AS type, e.metadata AS metadata
    FROM run_events_fts
    JOIN run_events e ON e.rowid = run_events_fts.rowid
    WHERE run_events_fts MATCH ${match}
      AND e.org_id = ${input.orgId}
      ${threadFilter}
      ${conversationalFilter}
      ${agentFilter}
      ${hiddenFilter}
    ORDER BY e.timestamp DESC, e.thread_seq DESC
    LIMIT ${fetchLimit}
  `.execute(input.executor);
  return result.rows;
}

async function searchPostgres(
  input: SearchThreadEventsInput,
  tokens: readonly string[],
  fetchLimit: number,
): Promise<SearchRow[]> {
  const tsQuery = postgresThreadTsQuery(tokens);
  const threadFilter =
    input.threadId !== undefined && input.threadId !== ''
      ? sql`AND e.thread_id = ${input.threadId}`
      : sql``;
  const conversationalFilter =
    input.conversationalOnly === true ? sql`AND e.conversational = 1` : sql``;
  const agentFilter =
    input.agentId !== undefined && input.agentId !== ''
      ? sql`AND (e.metadata::jsonb) ->> 'agentId' = ${input.agentId}`
      : sql``;
  const visibleCte = visibleThreadsCte(input);
  const hiddenFilter =
    input.excludeHiddenThreads === true
      ? sql`AND e.thread_id IN (SELECT id FROM visible_threads)`
      : sql``;
  if (tsQuery === undefined) {
    const result = await sql<SearchRow>`
      ${visibleCte}
      SELECT e.thread_id AS thread_id, e.thread_seq AS thread_seq,
             e.run_id AS run_id, e.seq AS seq, e.type AS type, e.metadata AS metadata
      FROM run_events e
      WHERE e.org_id = ${input.orgId}
        ${threadFilter}
        ${conversationalFilter}
        ${agentFilter}
        ${hiddenFilter}
      ORDER BY e.timestamp DESC, e.thread_seq DESC
      LIMIT ${fetchLimit}
    `.execute(input.executor);
    return result.rows;
  }
  const result = await sql<SearchRow>`
    ${visibleCte}
    SELECT e.thread_id AS thread_id, e.thread_seq AS thread_seq,
           e.run_id AS run_id, e.seq AS seq, e.type AS type, e.metadata AS metadata
    FROM run_events e
    WHERE e.org_id = ${input.orgId}
      AND e.search_vector @@ to_tsquery('simple', ${tsQuery})
      ${threadFilter}
      ${conversationalFilter}
      ${agentFilter}
      ${hiddenFilter}
    ORDER BY e.timestamp DESC, e.thread_seq DESC
    LIMIT ${fetchLimit}
  `.execute(input.executor);
  return result.rows;
}

function visibleThreadsCte(input: SearchThreadEventsInput) {
  if (input.excludeHiddenThreads !== true) {
    return sql``;
  }
  return sql`WITH RECURSIVE visible_threads(id) AS (
    SELECT id FROM threads
    WHERE org_id = ${input.orgId} AND kind NOT IN ('workflow', 'subagent')
    UNION
    SELECT t.id FROM threads t
    JOIN visible_threads v ON t.parent_thread_id = v.id
    WHERE t.org_id = ${input.orgId} AND t.kind = 'subagent'
  )`;
}

function toHit(row: SearchRow): ThreadSearchHit {
  const metadata = metadataOf(row.metadata);
  const author = authorOf(metadata);
  const role = row.type === 'user' ? 'user' : 'assistant';
  return {
    threadId: row.thread_id,
    threadSeq: row.thread_seq,
    role,
    ...(author !== undefined ? { author } : {}),
    text: textOf(metadata, row.metadata),
    ...(row.run_id !== null ? { runId: row.run_id } : {}),
    ...(row.seq !== null ? { seq: row.seq } : {}),
  };
}

function metadataOf(metadata: string | null): Record<string, unknown> {
  if (metadata === null) {
    return {};
  }
  try {
    const parsed: unknown = JSON.parse(metadata);
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : {};
  } catch {
    return {};
  }
}

function authorOf(metadata: Record<string, unknown>): string | undefined {
  const author = metadata.author;
  if (!author || typeof author !== 'object' || Array.isArray(author)) {
    return undefined;
  }
  const displayName = (author as Record<string, unknown>).displayName;
  return typeof displayName === 'string' ? displayName : undefined;
}

function textOf(metadata: Record<string, unknown>, raw: string | null): string {
  const text = metadata.text;
  if (typeof text === 'string') {
    return text;
  }
  return raw ?? '';
}
