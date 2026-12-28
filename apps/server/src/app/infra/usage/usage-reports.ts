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
import type { OrgSession } from '../persistence/persistence-provider.ts';
import { keyExpressionOf } from '../persistence/usage/usage-report.helpers.ts';
import {
  selectUsageIssueGroupRows,
  selectUsageRunGroupRows,
  selectUsageWorkflowGroupRows,
} from './usage-groups.report.ts';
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
  session: OrgSession;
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
  if (groupBy === 'issue' || groupBy === 'run' || groupBy === 'workflow') {
    return await buildGroupedUsageReport(deps, {
      groupBy,
      from,
      to,
      timezone,
      agents,
      models,
    });
  }
  const keyExpr = keyExpressionOf(groupBy, deps.session, { from, to, timezone });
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
  const query = {
    orgId: deps.orgId,
    executor: deps.executor,
    from,
    to,
    ...(agents === undefined ? {} : { agents }),
    ...(models === undefined ? {} : { models }),
  };
  const byModel = await selectUsageReportRows({
    ...query,
    keyExpr: sql<string>`usage.model`,
  });
  const byPurpose = await selectUsageReportRows({
    ...query,
    keyExpr: sql<string>`usage.purpose`,
  });
  const byKind = await selectUsageReportRows({
    ...query,
    keyExpr: sql<string>`usage.kind`,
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
    byPurpose,
    byKind,
    pricing: totals.pricing,
    range: { from, to, timezone, groupBy },
  };
}

async function buildGroupedUsageReport(
  deps: UsageReportDeps,
  range: {
    groupBy: 'issue' | 'run' | 'workflow';
    from: string;
    to: string;
    timezone: string;
    agents?: string[];
    models?: string[];
  },
): Promise<UsageReport> {
  const query = {
    orgId: deps.orgId,
    executor: deps.executor,
    from: range.from,
    to: range.to,
    ...(range.agents === undefined ? {} : { agents: range.agents }),
    ...(range.models === undefined ? {} : { models: range.models }),
  };
  let rows: UsageGroupRow[];
  if (range.groupBy === 'issue') {
    rows = await selectUsageIssueGroupRows(query);
  } else if (range.groupBy === 'workflow') {
    rows = await selectUsageWorkflowGroupRows(query);
  } else {
    rows = await selectUsageRunGroupRows(query);
  }
  const totals = await selectUsageTotals(query);
  const memberRows = await selectMemberAggregate(query);
  const byMember = byMemberOf(memberRows, await memberNames(deps));
  const breakdownQuery = {
    orgId: deps.orgId,
    executor: deps.executor,
    from: range.from,
    to: range.to,
    ...(range.agents === undefined ? {} : { agents: range.agents }),
    ...(range.models === undefined ? {} : { models: range.models }),
  };
  const byModel = await selectUsageReportRows({
    ...breakdownQuery,
    keyExpr: sql<string>`usage.model`,
  });
  const byPurpose = await selectUsageReportRows({
    ...breakdownQuery,
    keyExpr: sql<string>`usage.purpose`,
  });
  const byKind = await selectUsageReportRows({
    ...breakdownQuery,
    keyExpr: sql<string>`usage.kind`,
  });
  return {
    rows,
    totals: totals.totals,
    byMember,
    byModel,
    byPurpose,
    byKind,
    pricing: totals.pricing,
    range: {
      from: range.from,
      to: range.to,
      timezone: range.timezone,
      groupBy: range.groupBy,
    },
  };
}

async function memberNames(deps: UsageReportDeps): Promise<UsageMemberNameRow[]> {
  const memberships = await deps.memberships.listByOrg(deps.orgId);
  const userIds = [...new Set(memberships.map((membership) => membership.userId))];
  if (userIds.length === 0) {
    return [];
  }
  const users = await deps.users.findByIds(userIds);
  return users.map((user) => ({ userId: user.id, name: user.name }));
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
