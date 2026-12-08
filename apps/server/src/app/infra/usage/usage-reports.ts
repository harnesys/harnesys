import { sql } from 'kysely';
import { MembershipRepository } from '../../domain/identity/membership-repository.port.ts';
import { UserRepository } from '../../domain/identity/user-repository.port.ts';
import type {
  UsageGroupRow,
  UsageMemberNameRow,
  UsageReport,
  UsageReportRequest,
} from '../../domain/usage/usage-port.ts';
import { byMemberOf } from '../../domain/usage/usage-port.ts';
import type { OrgExecutor } from '../org-sqlite/org-executor.ts';
import type { PersistenceDialect } from '../persistence/usage/usage-report.helpers.ts';
import { keyExpressionOf } from '../persistence/usage/usage-report.helpers.ts';
import {
  selectMemberAggregate,
  selectUsageReportRows,
  selectUsageTotals,
} from './usage-report.query.ts';

const DAY_MS = 24 * 60 * 60 * 1000;

export interface UsageReportDeps {
  orgId: string;
  request: UsageReportRequest;
  executor: OrgExecutor;
  dialect: PersistenceDialect;
  users: UserRepository;
  memberships: MembershipRepository;
}

export async function buildUsageReport(deps: UsageReportDeps): Promise<UsageReport> {
  const groupBy = deps.request.groupBy ?? 'day';
  const from = deps.request.from ?? new Date(Date.now() - 30 * DAY_MS).toISOString();
  const to = deps.request.to ?? new Date().toISOString();
  const timezone = deps.request.timezone ?? 'UTC';
  const agents = deps.request.agents;
  const models = deps.request.models;
  const keyExpr = keyExpressionOf(groupBy, deps.dialect, { from, to, timezone });
  const rows = await selectUsageReportRows({
    orgId: deps.orgId,
    executor: deps.executor,
    keyExpr,
    from,
    to,
    ...(agents === undefined ? {} : { agents }),
    ...(models === undefined ? {} : { models }),
  });
  const totals = await selectUsageTotals({
    orgId: deps.orgId,
    executor: deps.executor,
    from,
    to,
    ...(agents === undefined ? {} : { agents }),
    ...(models === undefined ? {} : { models }),
  });
  const memberRows = await selectMemberAggregate({
    orgId: deps.orgId,
    executor: deps.executor,
    from,
    to,
    ...(agents === undefined ? {} : { agents }),
    ...(models === undefined ? {} : { models }),
  });
  const byMember = byMemberOf(memberRows, await memberNames(deps));
  const byModel = await selectUsageReportRows({
    orgId: deps.orgId,
    executor: deps.executor,
    keyExpr: sql<string>`usage.model`,
    from,
    to,
    ...(agents === undefined ? {} : { agents }),
    ...(models === undefined ? {} : { models }),
  });
  const labels = groupBy === 'thread' ? await threadLabels(deps, rows) : new Map<string, string>();
  return {
    rows: rows.map((row) => ({
      ...row,
      label: row.key === null ? null : (labels.get(row.key) ?? null),
    })),
    totals: totals.totals,
    byMember,
    byModel,
    pricing: totals.pricing,
    range: { from, to, timezone, groupBy },
  };
}

async function memberNames(deps: UsageReportDeps): Promise<UsageMemberNameRow[]> {
  const rows: UsageMemberNameRow[] = [];
  for (const membership of await deps.memberships.listByOrg(deps.orgId)) {
    const user = await deps.users.findById(membership.userId);
    if (user) {
      rows.push({ userId: user.id, name: user.name });
    }
  }
  return rows;
}

async function threadLabels(
  deps: UsageReportDeps,
  rows: UsageGroupRow[],
): Promise<Map<string, string>> {
  const ids = rows.map((row) => row.key).filter((key): key is string => key !== null);
  if (ids.length === 0) {
    return new Map();
  }
  const found = await deps.executor
    .selectFrom('threads')
    .select(['id', 'title'])
    .where('org_id', '=', deps.orgId)
    .where('id', 'in', ids)
    .execute();
  return new Map(found.map((row) => [row.id, row.title] as const));
}
