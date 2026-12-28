import { sql } from 'kysely';
import type { OrgExecutor } from './org-memory-promotion.store.ts';
import type { OrgMemorySettingsStore } from './org-memory-settings.store.ts';

export const MEMORY_CRAWL_INTERVAL_MS = 6 * 3_600_000;

const MEMORY_CRAWL_THREAD_DAYS = 30;
const MEMORY_CRAWL_THREAD_CAP = 20;

export async function crawlDue(
  settings: OrgMemorySettingsStore,
  orgId: string,
  nowMs: number,
): Promise<boolean> {
  const last = await settings.crawlInfo(orgId);
  if (!last?.lastCrawlAt) {
    return true;
  }
  const lastMs = Date.parse(last.lastCrawlAt);
  if (!Number.isFinite(lastMs)) {
    return true;
  }
  return nowMs - lastMs >= MEMORY_CRAWL_INTERVAL_MS / 2;
}

export async function recentThreadIdsOf(
  executor: OrgExecutor,
  orgId: string,
  agentId: string,
): Promise<string[]> {
  const since = new Date(Date.now() - MEMORY_CRAWL_THREAD_DAYS * DAY_MS).toISOString();
  const ratingScore = sql<number>`(
    SELECT COALESCE(SUM(CASE WHEN r.value = 1 THEN 1 WHEN r.value = 0 THEN -1 ELSE 0 END), 0)
    FROM thread_message_ratings r
    INNER JOIN run_events e
      ON e.org_id = r.org_id AND e.thread_id = r.thread_id AND e.thread_seq = r.thread_seq
    INNER JOIN runs ru
      ON ru.org_id = e.org_id AND ru.run_id = e.run_id
    WHERE r.org_id = ${orgId}
      AND r.thread_id = threads.id
      AND ru.agent_id = ${agentId}
  )`;
  const rows = await executor
    .selectFrom('threads')
    .innerJoin('thread_members', 'thread_members.thread_id', 'threads.id')
    .innerJoin('actors', (join) =>
      join
        .onRef('actors.id', '=', 'thread_members.actor_id')
        .onRef('actors.org_id', '=', 'thread_members.org_id'),
    )
    .select('threads.id')
    .where('threads.org_id', '=', orgId)
    .where('thread_members.org_id', '=', orgId)
    .where('actors.kind', '=', 'agent')
    .where('actors.ref_id', '=', agentId)
    .where('threads.updated_at', '>=', since)
    .where('threads.archived_at', 'is', null)
    .orderBy(ratingScore, 'desc')
    .orderBy('threads.updated_at', 'desc')
    .limit(MEMORY_CRAWL_THREAD_CAP)
    .execute();
  return rows.map((row) => row.id);
}

export async function latestRunIdOf(
  executor: OrgExecutor,
  orgId: string,
  threadId: string,
): Promise<string | undefined> {
  const row = await executor
    .selectFrom('runs')
    .select('run_id')
    .where('org_id', '=', orgId)
    .where('thread_id', '=', threadId)
    .orderBy('created_at', 'desc')
    .orderBy('last_seq', 'desc')
    .limit(1)
    .executeTakeFirst();
  return row?.run_id;
}

export async function countFacts(
  executor: OrgExecutor,
  orgId: string,
  agentName: string,
): Promise<number> {
  const row = await executor
    .selectFrom('memory_facts')
    .select(sql<number | string>`count(*)`.as('value'))
    .where('org_id', '=', orgId)
    .where('agent_name', '=', agentName)
    .where('archived_at', 'is', null)
    .executeTakeFirstOrThrow();
  return Number(row.value);
}

export async function countPromotions(
  executor: OrgExecutor,
  orgId: string,
  agentName: string,
): Promise<number> {
  const row = await executor
    .selectFrom('memory_promotions')
    .select(sql<number | string>`count(*)`.as('value'))
    .where('org_id', '=', orgId)
    .where('agent_name', '=', agentName)
    .executeTakeFirstOrThrow();
  return Number(row.value);
}

export interface AgentCrawlDelta {
  threads: number;
  facts: number;
  reflections: number;
  promotions: number;
}

export interface CrawlTotals {
  agents: number;
  threads: number;
  facts: number;
  reflections: number;
  promotions: number;
}

export function summaryOf(totals: CrawlTotals): string {
  return `${totals.agents} agents · ${totals.threads} threads consolidated · ${totals.facts} facts · ${totals.reflections} reflections · ${totals.promotions} promotions`;
}

export function cursorMoved(
  before: { lastRunId: string; lastSeq: number } | undefined,
  after: { lastRunId: string; lastSeq: number } | undefined,
): boolean {
  if (before === undefined || after === undefined) {
    return before !== after;
  }
  return before.lastRunId !== after.lastRunId || before.lastSeq !== after.lastSeq;
}

const DAY_MS = 24 * 3_600_000;
