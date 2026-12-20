import { Injectable } from '@harnesys/brix';
import type { Kysely, Transaction } from 'kysely';
import { sql } from 'kysely';
import { MembershipRepository } from '../../domain/identity/membership-repository.port.ts';
import { UserRepository } from '../../domain/identity/user-repository.port.ts';
import { orgTransactions } from '../../domain/persistence/transaction-context.ts';
import { UsageValidationError } from '../../domain/usage/usage.errors.ts';
import type {
  ManualPrice,
  NewUsageRecord,
  PriceOverride,
  UsageIssuesReport,
  UsageIssuesReportRequest,
  UsagePort,
  UsageReport,
  UsageReportRequest,
  UsageRepriceRequest,
  UsageRepriceResult,
  UsageRunCost,
  UsageRunsReport,
  UsageRunsReportRequest,
  UsageSummary,
  UsageSummaryRequest,
} from '../../domain/usage/usage-port.ts';
import { clampRunsLimit, clampRunsOffset } from '../../domain/usage/usage-port.ts';
import { writeExecutorFor } from '../org-sqlite/org-executor.ts';
import { kyselyExecutorFor } from '../org-sqlite/org-sqlite-session.ts';
import { conflictColumns } from '../persistence/org-sql.ts';
import { type OrgSession, PersistenceProvider } from '../persistence/persistence-provider.ts';
import type { OrgDB } from '../persistence/schema/org-db.ts';
import { selectRunsReport } from '../persistence/usage/usage-runs.report.ts';
import { selectIssuesReport } from './usage-issues.report.ts';
import { buildUsageReport } from './usage-reports.ts';
import { repriceUsage } from './usage-reprice.ts';
import { selectRunCosts, selectRunTokens, selectSumCostUsd } from './usage-run-costs.ts';
import { selectUsageSummary } from './usage-summary.report.ts';

type OrgExecutor = Kysely<OrgDB> | Transaction<OrgDB>;

const DAY_MS = 24 * 60 * 60 * 1000;

@Injectable()
export class UsageAdapter implements UsagePort {
  constructor(
    private readonly provider: PersistenceProvider,
    private readonly users: UserRepository,
    private readonly memberships: MembershipRepository,
  ) {}

  async report(orgId: string, request: UsageReportRequest): Promise<UsageReport> {
    const session = await this.provider.openOrg(orgId);
    return await buildUsageReport({
      orgId,
      request,
      executor: this.readerOf(orgId, session),
      session,
      users: this.users,
      memberships: this.memberships,
    });
  }

  async record(orgId: string, record: NewUsageRecord): Promise<void> {
    await orgTransactions().runInTransaction(
      orgId,
      async () => {
        await this.provider.openOrg(orgId);
        const values = usageValuesOf(orgId, record);
        const insert = writeExecutorFor(orgId).insertInto('usage').values(values);
        if (values.idempotency_key !== null) {
          await insert
            .onConflict((conflict) =>
              conflict.columns(['org_id', 'idempotency_key'] as const).doNothing(),
            )
            .execute();
          return;
        }
        await insert.execute();
      },
      'usage record',
    );
  }

  async sumRunTokens(orgId: string, runId: string): Promise<number> {
    const session = await this.provider.openOrg(orgId);
    return await selectRunTokens({ orgId, executor: this.readerOf(orgId, session), runId });
  }

  async sumCostUsdByRunIds(orgId: string, runIds: string[]): Promise<number> {
    if (runIds.length === 0) {
      return 0;
    }
    const session = await this.provider.openOrg(orgId);
    return await selectSumCostUsd({ orgId, executor: this.readerOf(orgId, session), runIds });
  }

  async runCostsByRunIds(orgId: string, runIds: string[]): Promise<UsageRunCost[]> {
    if (runIds.length === 0) {
      return [];
    }
    const session = await this.provider.openOrg(orgId);
    return await selectRunCosts({ orgId, executor: this.readerOf(orgId, session), runIds });
  }

  async sumAgentDayCostUsd(
    orgId: string,
    agentId: string,
    fromIso: string,
    toIso: string,
  ): Promise<number> {
    const session = await this.provider.openOrg(orgId);
    const result = await this.readerOf(orgId, session)
      .selectFrom('usage')
      .select(sql<number | string | null>`sum(usage.cost_usd)`.as('total'))
      .where('org_id', '=', orgId)
      .where('agent_id', '=', agentId)
      .where('purpose', 'not like', 'guard.%')
      .where('ts', '>=', fromIso)
      .where('ts', '<', toIso)
      .executeTakeFirst();
    return Number(result?.total ?? 0);
  }

  async sumOrgDayCostUsd(orgId: string, fromIso: string, toIso: string): Promise<number> {
    const session = await this.provider.openOrg(orgId);
    const result = await this.readerOf(orgId, session)
      .selectFrom('usage')
      .select(sql<number | string | null>`sum(usage.cost_usd)`.as('total'))
      .where('org_id', '=', orgId)
      .where('purpose', 'not like', 'guard.%')
      .where('ts', '>=', fromIso)
      .where('ts', '<', toIso)
      .executeTakeFirst();
    return Number(result?.total ?? 0);
  }

  async runsReport(orgId: string, request: UsageRunsReportRequest): Promise<UsageRunsReport> {
    const from = request.from ?? new Date(Date.now() - 30 * DAY_MS).toISOString();
    const to = request.to ?? new Date().toISOString();
    const limit = clampRunsLimit(request.limit);
    const offset = clampRunsOffset(request.offset);
    const session = await this.provider.openOrg(orgId);
    return await selectRunsReport({
      executor: this.readerOf(orgId, session),
      orgId,
      from,
      to,
      limit,
      offset,
      ...(request.agents === undefined ? {} : { agents: request.agents }),
      ...(request.models === undefined ? {} : { models: request.models }),
    });
  }

  async issuesReport(orgId: string, request: UsageIssuesReportRequest): Promise<UsageIssuesReport> {
    const from = request.from ?? new Date(Date.now() - 30 * DAY_MS).toISOString();
    const to = request.to ?? new Date().toISOString();
    const limit = clampRunsLimit(request.limit);
    const offset = clampRunsOffset(request.offset);
    const session = await this.provider.openOrg(orgId);
    return await selectIssuesReport({
      executor: this.readerOf(orgId, session),
      orgId,
      session,
      from,
      to,
      limit,
      offset,
      ...(request.agents === undefined ? {} : { agents: request.agents }),
      ...(request.models === undefined ? {} : { models: request.models }),
    });
  }

  async reprice(orgId: string, request: UsageRepriceRequest): Promise<UsageRepriceResult> {
    return await orgTransactions().runInTransaction(
      orgId,
      async () => {
        await this.provider.openOrg(orgId);
        return await repriceUsage({
          orgId,
          executor: writeExecutorFor(orgId),
          request,
        });
      },
      'usage reprice',
    );
  }

  async getPriceOverride(orgId: string, modelId: string): Promise<PriceOverride | null> {
    const session = await this.provider.openOrg(orgId);
    const result = await this.readerOf(orgId, session)
      .selectFrom('price_overrides')
      .select(['model_id', 'input_per_1m', 'output_per_1m'])
      .where('org_id', '=', orgId)
      .where('model_id', '=', modelId)
      .executeTakeFirst();
    return result === undefined ? null : toPriceOverride(result);
  }

  async listPriceOverrides(orgId: string): Promise<PriceOverride[]> {
    const session = await this.provider.openOrg(orgId);
    const rows = await this.readerOf(orgId, session)
      .selectFrom('price_overrides')
      .select(['model_id', 'input_per_1m', 'output_per_1m'])
      .where('org_id', '=', orgId)
      .execute();
    return rows.map((row) => toPriceOverride(row));
  }

  async setPriceOverride(orgId: string, modelId: string, price: ManualPrice): Promise<void> {
    await orgTransactions().runInTransaction(
      orgId,
      async () => {
        const session = await this.provider.openOrg(orgId);
        const values = {
          org_id: orgId,
          model_id: modelId,
          input_per_1m: price.inputPer1M,
          output_per_1m: price.outputPer1M,
        };
        await writeExecutorFor(orgId)
          .insertInto('price_overrides')
          .values(values)
          .onConflict((conflict) =>
            conflict.columns(conflictColumns(session, ['model_id'] as const)).doUpdateSet({
              input_per_1m: values.input_per_1m,
              output_per_1m: values.output_per_1m,
            }),
          )
          .execute();
      },
      'price override put',
    );
  }

  async deletePriceOverride(orgId: string, modelId: string): Promise<boolean> {
    return await orgTransactions().runInTransaction(
      orgId,
      async () => {
        await this.provider.openOrg(orgId);
        const removed = await writeExecutorFor(orgId)
          .deleteFrom('price_overrides')
          .where('org_id', '=', orgId)
          .where('model_id', '=', modelId)
          .returning('model_id')
          .executeTakeFirst();
        return removed !== undefined;
      },
      'price override delete',
    );
  }

  async markBudgetMark(
    orgId: string,
    entityId: string,
    scope: string,
    percent: number,
    markedAt: string,
  ): Promise<boolean> {
    return await orgTransactions().runInTransaction(
      orgId,
      async () => {
        await this.provider.openOrg(orgId);
        const executor = writeExecutorFor(orgId);
        const existing = await executor
          .selectFrom('budget_marks')
          .select('entity_id')
          .where('org_id', '=', orgId)
          .where('entity_id', '=', entityId)
          .where('scope', '=', scope)
          .where('percent', '=', percent)
          .executeTakeFirst();
        if (existing !== undefined) {
          return false;
        }
        await executor
          .insertInto('budget_marks')
          .values({ org_id: orgId, entity_id: entityId, scope, percent, marked_at: markedAt })
          .execute();
        return true;
      },
      'budget mark',
    );
  }

  async summary(orgId: string, request: UsageSummaryRequest): Promise<UsageSummary> {
    if (request.since !== undefined && Number.isNaN(Date.parse(request.since))) {
      throw new UsageValidationError(`since is not a valid ISO date: ${request.since}`);
    }
    const session = await this.provider.openOrg(orgId);
    return await selectUsageSummary(this.readerOf(orgId, session), orgId, request);
  }

  private readerOf(orgId: string, session: OrgSession): OrgExecutor {
    return kyselyExecutorFor(orgId, session);
  }
}

function usageValuesOf(orgId: string, record: NewUsageRecord) {
  return {
    ...identityValuesOf(orgId, record),
    ...tokenValuesOf(record),
    ...costValuesOf(record),
  };
}

function identityValuesOf(orgId: string, record: NewUsageRecord) {
  return {
    id: record.id,
    org_id: orgId,
    ts: record.ts,
    thread_id: record.threadId ?? null,
    project_id: record.projectId ?? null,
    user_id: record.userId ?? null,
    agent_id: record.agentId ?? null,
    run_id: record.runId ?? null,
    model: record.model,
    model_id: record.modelId ?? null,
    idempotency_key: record.idempotencyKey ?? null,
  };
}

function tokenValuesOf(record: NewUsageRecord) {
  return {
    input_tokens: record.inputTokens,
    output_tokens: record.outputTokens,
    cache_read_tokens: record.cacheReadTokens ?? null,
    cache_write_tokens: record.cacheWriteTokens ?? null,
    reasoning_tokens: record.reasoningTokens ?? null,
    images: record.images ?? null,
    duration_ms: record.durationMs ?? null,
    kind: record.kind ?? 'chat',
    purpose: record.purpose ?? 'run.chat',
    status: record.status ?? 'ok',
  };
}

function costValuesOf(record: NewUsageRecord) {
  return {
    cost_usd: record.costUsd ?? 0,
    pricing_source: record.pricingSource ?? 'none',
    provider_cost_usd: record.providerCostUsd ?? null,
    input_price_per_1m: record.prices?.inputPer1M ?? null,
    output_price_per_1m: record.prices?.outputPer1M ?? null,
    cache_read_price_per_1m: record.prices?.cacheReadPer1M ?? null,
    cache_write_price_per_1m: record.prices?.cacheWritePer1M ?? null,
    image_price_usd: record.prices?.perImageUsd ?? null,
    request_price_usd: record.prices?.perRequestUsd ?? null,
  };
}

function toPriceOverride(row: {
  model_id: string;
  input_per_1m: number;
  output_per_1m: number;
}): PriceOverride {
  return {
    modelId: row.model_id,
    inputPer1M: row.input_per_1m,
    outputPer1M: row.output_per_1m,
  };
}
