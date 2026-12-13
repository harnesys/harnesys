import { Injectable } from '@harnesys/brix';
import type { GuardFinding, GuardFindingsCounts, GuardRelease } from '@harnesys/contracts';
import { sql } from 'kysely';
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
import {
  emptyCounts,
  findingRow,
  pruneFindings,
  pruneReleases,
  revokeReleaseWith,
  toFinding,
  toRelease,
  writeRelease,
} from './guard-findings.journal.ts';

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
        await pruneReleases(executor, input.orgId, input.releaseDays);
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
        const result = await writeExecutorFor(orgId)
          .deleteFrom('guard_findings')
          .where('org_id', '=', orgId)
          .executeTakeFirst();
        return Number(result.numDeletedRows ?? 0);
      },
      'guard findings clear',
    );
  }

  async isReleased(orgId: string, contentHash: string, activeSince: string): Promise<boolean> {
    try {
      const session = await this.provider.openOrg(orgId);
      const row = await kyselyExecutorFor(orgId, session)
        .selectFrom('guard_releases')
        .select('content_hash')
        .where('org_id', '=', orgId)
        .where('content_hash', '=', contentHash)
        .where('released_at', '>=', activeSince)
        .executeTakeFirst();
      return row !== undefined;
    } catch {
      return false;
    }
  }

  async listReleases(orgId: string, activeSince: string): Promise<GuardRelease[]> {
    const session = await this.provider.openOrg(orgId);
    const rows = await kyselyExecutorFor(orgId, session)
      .selectFrom('guard_releases')
      .selectAll()
      .where('org_id', '=', orgId)
      .where('released_at', '>=', activeSince)
      .orderBy('released_at', 'desc')
      .limit(200)
      .execute();
    return rows.map(toRelease);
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
        await writeRelease(executor, orgId, row, releasedBy);
        return toFinding({ ...row, released_at: new Date().toISOString() });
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
        await revokeReleaseWith(executor, orgId, row.content_hash);
        return toFinding({ ...row, released_at: null });
      },
      'guard finding release revoke',
    );
  }

  async revokeRelease(orgId: string, contentHash: string): Promise<boolean> {
    return await orgTransactions().runInTransaction(
      orgId,
      async () => {
        await this.provider.openOrg(orgId);
        return await revokeReleaseWith(writeExecutorFor(orgId), orgId, contentHash);
      },
      'guard release revoke',
    );
  }
}
