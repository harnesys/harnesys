import { Injectable } from '@harnesys/brix';
import {
  GuardActionSchema,
  type GuardFinding,
  GuardFindingActionSchema,
  type GuardFindingsCounts,
  GuardSeamSchema,
  type GuardSkipReason,
  GuardSkipReasonSchema,
  type GuardVerdictLabel,
  GuardVerdictLabelSchema,
} from '@harnesys/contracts';
import { type Kysely, sql, type Transaction } from 'kysely';
import {
  type GuardFindingInput,
  type GuardFindingsFilter,
  type GuardFindingsPage,
  GuardFindingsPort,
} from '../../domain/content-guard/guard-findings.port.ts';
import { orgTransactions } from '../../domain/persistence/transaction-context.ts';
import { writeExecutorFor } from '../org-sqlite/org-executor.ts';
import { kyselyExecutorFor } from '../org-sqlite/org-sqlite-session.ts';
import { PersistenceProvider } from '../persistence/persistence-provider.ts';
import type { GuardFindingsTable } from '../persistence/schema/org-db.guard.ts';
import type { OrgDB } from '../persistence/schema/org-db.ts';

const RELEASE_TTL_DAYS = 365;

type OrgExecutor = Kysely<OrgDB> | Transaction<OrgDB>;

@Injectable()
export class GuardFindingsStore extends GuardFindingsPort {
  constructor(private readonly provider: PersistenceProvider) {
    super();
  }

  async record(input: GuardFindingInput): Promise<void> {
    await orgTransactions().runInTransaction(
      input.orgId,
      async () => {
        await this.provider.openOrg(input.orgId);
        const executor = writeExecutorFor(input.orgId);
        await executor.insertInto('guard_findings').values(findingRow(input)).execute();
        await pruneFindings(executor, input.orgId, input.retentionDays);
        await pruneReleases(executor, input.orgId);
      },
      'guard finding record',
    );
  }

  async list(orgId: string, filter: GuardFindingsFilter): Promise<GuardFindingsPage> {
    const session = await this.provider.openOrg(orgId);
    const reader = kyselyExecutorFor(orgId, session);
    let query = reader.selectFrom('guard_findings').selectAll().where('org_id', '=', orgId);
    if (filter.seam !== undefined) {
      query = query.where('seam', '=', filter.seam);
    }
    if (filter.action !== undefined) {
      query = query.where('action', '=', filter.action);
    }
    if (filter.label !== undefined) {
      query = query.where('label', '=', filter.label);
    }
    const rows = await query
      .orderBy('ts', 'desc')
      .orderBy('id', 'desc')
      .limit(filter.limit)
      .execute();
    const counts = await this.counts(orgId);
    return {
      findings: rows.flatMap((row) => {
        const finding = toFinding(row);
        return finding === undefined ? [] : [finding];
      }),
      counts,
    };
  }

  async counts(orgId: string): Promise<GuardFindingsCounts> {
    const dayAgo = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
    const weekAgo = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString();
    try {
      const session = await this.provider.openOrg(orgId);
      const row = await kyselyExecutorFor(orgId, session)
        .selectFrom('guard_findings')
        .select([
          sql<number>`count(*)`.as('total'),
          sql<number>`coalesce(sum(case when planned_action is not null or action in ('tag', 'quarantine', 'block') then 1 else 0 end), 0)`.as(
            'flagged',
          ),
          sql<number>`coalesce(sum(case when action = 'quarantine' then 1 else 0 end), 0)`.as(
            'quarantined',
          ),
          sql<number>`coalesce(sum(case when released_at is not null then 1 else 0 end), 0)`.as(
            'released',
          ),
          sql<number>`coalesce(sum(case when action = 'skipped' then 1 else 0 end), 0)`.as(
            'skipped',
          ),
          sql<number>`coalesce(sum(case when ts >= ${dayAgo} then 1 else 0 end), 0)`.as('last24h'),
          sql<number>`coalesce(sum(case when ts >= ${weekAgo} then 1 else 0 end), 0)`.as('last7d'),
        ])
        .where('org_id', '=', orgId)
        .executeTakeFirst();
      return {
        total: Number(row?.total ?? 0),
        flagged: Number(row?.flagged ?? 0),
        quarantined: Number(row?.quarantined ?? 0),
        released: Number(row?.released ?? 0),
        skipped: Number(row?.skipped ?? 0),
        last24h: Number(row?.last24h ?? 0),
        last7d: Number(row?.last7d ?? 0),
      };
    } catch {
      return emptyCounts();
    }
  }

  async clear(orgId: string): Promise<number> {
    return await orgTransactions().runInTransaction(
      orgId,
      async () => {
        await this.provider.openOrg(orgId);
        const executor = writeExecutorFor(orgId);
        const result = await executor
          .deleteFrom('guard_findings')
          .where('org_id', '=', orgId)
          .executeTakeFirst();
        return Number(result.numDeletedRows ?? 0);
      },
      'guard findings clear',
    );
  }

  async isReleased(orgId: string, contentHash: string): Promise<boolean> {
    try {
      const session = await this.provider.openOrg(orgId);
      const row = await kyselyExecutorFor(orgId, session)
        .selectFrom('guard_releases')
        .select('content_hash')
        .where('org_id', '=', orgId)
        .where('content_hash', '=', contentHash)
        .executeTakeFirst();
      return row !== undefined;
    } catch {
      return false;
    }
  }

  async release(
    orgId: string,
    findingId: string,
    releasedBy?: string,
  ): Promise<GuardFinding | undefined> {
    return await orgTransactions().runInTransaction(
      orgId,
      async () => {
        await this.provider.openOrg(orgId);
        const executor = writeExecutorFor(orgId);
        const row = await executor
          .selectFrom('guard_findings')
          .selectAll()
          .where('org_id', '=', orgId)
          .where('id', '=', findingId)
          .executeTakeFirst();
        if (row === undefined) {
          return undefined;
        }
        const now = new Date().toISOString();
        await executor
          .insertInto('guard_releases')
          .values({
            org_id: orgId,
            content_hash: row.content_hash,
            finding_id: row.id,
            released_at: now,
            released_by: releasedBy ?? null,
          })
          .onConflict((conflict) =>
            conflict.columns(['org_id', 'content_hash']).doUpdateSet({
              finding_id: row.id,
              released_at: now,
              released_by: releasedBy ?? null,
            }),
          )
          .execute();
        await executor
          .updateTable('guard_findings')
          .set({ released_at: now })
          .where('org_id', '=', orgId)
          .where('content_hash', '=', row.content_hash)
          .execute();
        return toFinding({ ...row, released_at: now });
      },
      'guard finding release',
    );
  }

  async revoke(orgId: string, findingId: string): Promise<GuardFinding | undefined> {
    return await orgTransactions().runInTransaction(
      orgId,
      async () => {
        await this.provider.openOrg(orgId);
        const executor = writeExecutorFor(orgId);
        const row = await executor
          .selectFrom('guard_findings')
          .selectAll()
          .where('org_id', '=', orgId)
          .where('id', '=', findingId)
          .executeTakeFirst();
        if (row === undefined) {
          return undefined;
        }
        await executor
          .deleteFrom('guard_releases')
          .where('org_id', '=', orgId)
          .where('content_hash', '=', row.content_hash)
          .execute();
        await executor
          .updateTable('guard_findings')
          .set({ released_at: null })
          .where('org_id', '=', orgId)
          .where('content_hash', '=', row.content_hash)
          .execute();
        return toFinding({ ...row, released_at: null });
      },
      'guard finding release revoke',
    );
  }
}

function findingRow(input: GuardFindingInput) {
  const now = new Date().toISOString();
  return {
    id: input.id,
    org_id: input.orgId,
    ts: now,
    seam: input.seam,
    action: input.action,
    planned_action: input.plannedAction ?? null,
    dry_run: input.dryRun ? 1 : 0,
    released_at: input.released ? now : null,
    agent_id: input.agentId ?? null,
    thread_id: input.threadId ?? null,
    run_id: input.runId ?? null,
    tool: input.tool ?? null,
    origin: input.origin ?? null,
    label: input.label ?? null,
    score: input.score ?? null,
    skipped: input.skipped ?? null,
    signals_json: JSON.stringify(input.signals),
    line: input.line ?? null,
    excerpt: input.excerpt ?? null,
    content_hash: input.contentHash,
    usage_id: input.usageId ?? null,
    model: input.model ?? null,
  };
}

async function pruneFindings(
  executor: OrgExecutor,
  orgId: string,
  retentionDays: number,
): Promise<void> {
  const cutoff = new Date(Date.now() - retentionDays * 24 * 60 * 60 * 1000).toISOString();
  await executor
    .deleteFrom('guard_findings')
    .where('org_id', '=', orgId)
    .where('ts', '<', cutoff)
    .execute();
}

async function pruneReleases(executor: OrgExecutor, orgId: string): Promise<void> {
  const cutoff = new Date(Date.now() - RELEASE_TTL_DAYS * 24 * 60 * 60 * 1000).toISOString();
  await executor
    .deleteFrom('guard_releases')
    .where('org_id', '=', orgId)
    .where('released_at', '<', cutoff)
    .execute();
}

function toFinding(row: GuardFindingsTable): GuardFinding | undefined {
  const seam = GuardSeamSchema.safeParse(row.seam);
  const action = GuardFindingActionSchema.safeParse(row.action);
  if (!seam.success || !action.success) {
    return undefined;
  }
  const planned =
    row.planned_action === null ? undefined : GuardActionSchema.safeParse(row.planned_action);
  return {
    id: row.id,
    ts: row.ts,
    seam: seam.data,
    action: action.data,
    plannedAction: planned?.success === true ? planned.data : null,
    dryRun: row.dry_run === 1,
    released: row.released_at !== null,
    agentId: row.agent_id,
    threadId: row.thread_id,
    runId: row.run_id,
    tool: row.tool,
    origin: row.origin,
    label: labelOf(row.label),
    score: row.score,
    skipped: skipOf(row.skipped),
    signals: parseSignals(row.signals_json),
    line: row.line,
    excerpt: row.excerpt,
    model: row.model,
  };
}

function labelOf(value: string | null): GuardVerdictLabel | null {
  if (value === null) {
    return null;
  }
  const parsed = GuardVerdictLabelSchema.safeParse(value);
  return parsed.success ? parsed.data : null;
}

function skipOf(value: string | null): GuardSkipReason | null {
  if (value === null) {
    return null;
  }
  const parsed = GuardSkipReasonSchema.safeParse(value);
  return parsed.success ? parsed.data : null;
}

function parseSignals(raw: string): string[] {
  try {
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((item) => typeof item === 'string') : [];
  } catch {
    return [];
  }
}

function emptyCounts(): GuardFindingsCounts {
  return { total: 0, flagged: 0, quarantined: 0, released: 0, skipped: 0, last24h: 0, last7d: 0 };
}
