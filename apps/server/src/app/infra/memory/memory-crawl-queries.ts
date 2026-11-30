import { and, count, desc, eq, gte } from 'drizzle-orm';
import { HostFsLayoutPort } from '../../domain/machine/host-fs-layout.port.ts';
import { type OrgSqliteDb, withOrgSqlite } from '../org-sqlite/org-sqlite-session.ts';
import {
  memoryFactsTable,
  memoryPromotionsTable,
  runsTable,
  threadAgentsTable,
  threadsTable,
} from '../org-sqlite/schema/index.ts';
import { memoryCrawlRecord } from './org-memory-settings.store.ts';

export const MEMORY_CRAWL_INTERVAL_MS = 6 * 3_600_000;

const MEMORY_CRAWL_THREAD_DAYS = 30;
const MEMORY_CRAWL_THREAD_CAP = 20;

export function crawlDue(orgId: string, layout: HostFsLayoutPort, nowMs: number): boolean {
  const last = withOrgSqlite(layout, orgId, (db) => memoryCrawlRecord(db, orgId));
  if (!last?.lastCrawlAt) {
    return true;
  }
  const lastMs = Date.parse(last.lastCrawlAt);
  if (!Number.isFinite(lastMs)) {
    return true;
  }
  return nowMs - lastMs >= MEMORY_CRAWL_INTERVAL_MS / 2;
}

export function recentThreadsOf(db: OrgSqliteDb, orgId: string, agentId: string) {
  const since = new Date(Date.now() - MEMORY_CRAWL_THREAD_DAYS * DAY_MS).toISOString();
  return db
    .select({ thread: threadsTable })
    .from(threadsTable)
    .innerJoin(threadAgentsTable, eq(threadAgentsTable.threadId, threadsTable.id))
    .where(
      and(
        eq(threadsTable.orgId, orgId),
        eq(threadAgentsTable.agentId, agentId),
        gte(threadsTable.updatedAt, since),
      ),
    )
    .orderBy(desc(threadsTable.updatedAt))
    .limit(MEMORY_CRAWL_THREAD_CAP)
    .all()
    .map((row) => row.thread);
}

export function latestRunIdOf(db: OrgSqliteDb, threadId: string): string | undefined {
  return db
    .select({ runId: runsTable.runId })
    .from(runsTable)
    .where(eq(runsTable.threadId, threadId))
    .orderBy(desc(runsTable.createdAt), desc(runsTable.lastSeq))
    .limit(1)
    .get()?.runId;
}

export function countFacts(db: OrgSqliteDb, orgId: string, agentName: string): number {
  return (
    db
      .select({ value: count() })
      .from(memoryFactsTable)
      .where(and(eq(memoryFactsTable.orgId, orgId), eq(memoryFactsTable.agentName, agentName)))
      .get()?.value ?? 0
  );
}

export function countPromotions(db: OrgSqliteDb, orgId: string, agentName: string): number {
  return (
    db
      .select({ value: count() })
      .from(memoryPromotionsTable)
      .where(
        and(eq(memoryPromotionsTable.orgId, orgId), eq(memoryPromotionsTable.agentName, agentName)),
      )
      .get()?.value ?? 0
  );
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
