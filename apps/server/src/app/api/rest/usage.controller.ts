import { Body, Controller, Delete, Get, Param, Post, Put, Query, UseGuards } from '@harnesys/brix';
import { DeletePriceOverrideUseCase } from '../../application/usage/delete-price-override.use-case.ts';
import { ListPriceOverridesUseCase } from '../../application/usage/list-price-overrides.use-case.ts';
import { RepriceUsageUseCase } from '../../application/usage/reprice-usage.use-case.ts';
import { RunUsageUseCase } from '../../application/usage/run-usage.use-case.ts';
import { SetPriceOverrideUseCase } from '../../application/usage/set-price-override.use-case.ts';
import { UsageIssuesReportUseCase } from '../../application/usage/usage-issues-report.use-case.ts';
import { UsageReportUseCase } from '../../application/usage/usage-report.use-case.ts';
import { UsageRunsReportUseCase } from '../../application/usage/usage-runs-report.use-case.ts';
import type {
  UsageIssuesReport,
  UsageReport,
  UsageRepriceResult,
} from '../../domain/usage/usage-port.ts';
import { OrgAccessGuard } from '../guards/org-access.guard.ts';
import { OrgUpdateGuard } from '../guards/org-update.guard.ts';
import {
  type PriceOverrideBody,
  PriceOverrideBodySchema,
  type UsageIssuesQuery,
  UsageIssuesQuerySchema,
  type UsageQuery,
  UsageQuerySchema,
  type UsageRepriceQuery,
  UsageRepriceQuerySchema,
  type UsageRunsQuery,
  UsageRunsQuerySchema,
} from './usage.schema.ts';

@UseGuards(OrgAccessGuard)
@Controller('orgs/:orgId/usage')
export class UsageController {
  constructor(
    private readonly report: UsageReportUseCase,
    private readonly runs: UsageRunsReportUseCase,
    private readonly issues: UsageIssuesReportUseCase,
    private readonly runUsageUseCase: RunUsageUseCase,
    private readonly setPriceOverride: SetPriceOverrideUseCase,
    private readonly listPriceOverrides: ListPriceOverridesUseCase,
    private readonly deletePriceOverride: DeletePriceOverrideUseCase,
    private readonly reprice: RepriceUsageUseCase,
  ) {}

  @Get()
  async list(
    @Param('orgId') orgId: string,
    @Query(UsageQuerySchema) query: UsageQuery,
  ): Promise<UsageReport> {
    return await this.report.execute({
      orgId,
      groupBy: query.groupBy,
      from: query.from,
      to: query.to,
      agents: splitIds(query.agents),
      models: splitIds(query.models),
    });
  }

  @Get('runs')
  async listRuns(
    @Param('orgId') orgId: string,
    @Query(UsageRunsQuerySchema) query: UsageRunsQuery,
  ) {
    return await this.runs.execute({
      orgId,
      ...(query.from ? { from: query.from } : {}),
      ...(query.to ? { to: query.to } : {}),
      ...(query.limit === undefined ? {} : { limit: query.limit }),
      ...(query.offset === undefined ? {} : { offset: query.offset }),
      ...(query.agents ? { agents: splitIds(query.agents) } : {}),
      ...(query.models ? { models: splitIds(query.models) } : {}),
      ...(query.q === undefined ? {} : { q: query.q }),
    });
  }

  @Get('issues')
  async listIssues(
    @Param('orgId') orgId: string,
    @Query(UsageIssuesQuerySchema) query: UsageIssuesQuery,
  ): Promise<UsageIssuesReport> {
    return await this.issues.execute({
      orgId,
      ...(query.from ? { from: query.from } : {}),
      ...(query.to ? { to: query.to } : {}),
      ...(query.limit === undefined ? {} : { limit: query.limit }),
      ...(query.offset === undefined ? {} : { offset: query.offset }),
      ...(query.agents ? { agents: splitIds(query.agents) } : {}),
      ...(query.models ? { models: splitIds(query.models) } : {}),
      ...(query.q === undefined ? {} : { q: query.q }),
    });
  }

  @Get('runs/:runId')
  async runUsage(@Param('orgId') orgId: string, @Param('runId') runId: string) {
    return await this.runUsageUseCase.execute(orgId, runId);
  }

  @UseGuards(OrgUpdateGuard)
  @Post('reprice')
  async repriceUsage(
    @Param('orgId') orgId: string,
    @Body(UsageRepriceQuerySchema) body: UsageRepriceQuery,
  ): Promise<UsageRepriceResult> {
    return await this.reprice.execute({
      orgId,
      ...(body.from ? { from: body.from } : {}),
      ...(body.to ? { to: body.to } : {}),
      ...(body.modelId ? { modelId: body.modelId } : {}),
      ...(body.dryRun === undefined ? {} : { dryRun: body.dryRun }),
    });
  }

  @UseGuards(OrgUpdateGuard)
  @Put('price-overrides')
  async setPrice(
    @Param('orgId') orgId: string,
    @Body(PriceOverrideBodySchema) body: PriceOverrideBody,
  ): Promise<{ modelId: string; inputPer1M: number; outputPer1M: number }> {
    const price = await this.setPriceOverride.execute({
      orgId,
      modelId: body.modelId,
      inputPer1M: body.inputPer1M,
      outputPer1M: body.outputPer1M,
    });
    return { modelId: body.modelId, ...price };
  }

  @Get('price-overrides')
  async listPrices(@Param('orgId') orgId: string): Promise<{
    overrides: { modelId: string; inputPer1M: number; outputPer1M: number }[];
  }> {
    const overrides = await this.listPriceOverrides.execute({ orgId });
    return {
      overrides: overrides.map((override) => ({
        modelId: override.modelId,
        inputPer1M: override.inputPer1M,
        outputPer1M: override.outputPer1M,
      })),
    };
  }

  @UseGuards(OrgUpdateGuard)
  @Delete('price-overrides/:modelId')
  async removePrice(
    @Param('orgId') orgId: string,
    @Param('modelId') modelId: string,
  ): Promise<{ removed: boolean }> {
    return { removed: await this.deletePriceOverride.execute({ orgId, modelId }) };
  }
}

function splitIds(value: string | undefined): string[] | undefined {
  if (value === undefined) {
    return undefined;
  }
  const ids = value
    .split(',')
    .map((id) => id.trim())
    .filter((id) => id.length > 0);
  return ids.length === 0 ? undefined : ids;
}
