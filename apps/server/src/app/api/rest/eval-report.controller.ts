import { Body, Controller, Get, HttpCode, Param, Post, Query, UseGuards } from '@harnesys/brix';
import type {
  CompareEvalVariantsQuery,
  EvalBenchResult,
  EvalCompareVariantsResponse,
  EvalExperimentReport,
  EvalTrialTrace,
  EvalTrialTraceQuery,
  PublishEvalScorecardBody,
  PublishEvalScorecardResponse,
} from '@harnesys/contracts';
import {
  CompareEvalVariantsQuerySchema,
  EvalTrialTraceQuerySchema,
  PublishEvalScorecardBodySchema,
} from '@harnesys/contracts';
import { CompareEvalVariantsUseCase } from '../../application/eval/compare-eval-variants.use-case.ts';
import { ExportEvalResultUseCase } from '../../application/eval/export-eval-result.use-case.ts';
import { GetEvalExperimentReportUseCase } from '../../application/eval/get-eval-experiment-report.use-case.ts';
import { GetEvalTrialTraceUseCase } from '../../application/eval/get-eval-trial-trace.use-case.ts';
import { PublishEvalScorecardUseCase } from '../../application/eval/publish-eval-scorecard.use-case.ts';
import type { UserPrincipal } from '../../domain/identity/principal.ts';
import { DeskReadGuard, DeskWriteGuard } from '../guards/desk-access.guard.ts';
import { OrgAccessGuard } from '../guards/org-access.guard.ts';
import { SessionPrincipal } from '../guards/session.guard.ts';

@UseGuards(OrgAccessGuard, DeskReadGuard)
@Controller('orgs/:orgId/evals')
export class EvalReportController {
  constructor(
    private readonly getExperimentReport: GetEvalExperimentReportUseCase,
    private readonly compareVariants: CompareEvalVariantsUseCase,
    private readonly getTrialTrace: GetEvalTrialTraceUseCase,
    private readonly publishScorecard: PublishEvalScorecardUseCase,
    private readonly exportEvalResult: ExportEvalResultUseCase,
  ) {}

  @Get(':benchId/compare')
  compare(
    @Param('orgId') orgId: string,
    @Param('benchId') benchId: string,
    @Query(CompareEvalVariantsQuerySchema) query: CompareEvalVariantsQuery,
  ): Promise<EvalCompareVariantsResponse> {
    return this.compareVariants.execute({
      orgId,
      benchId,
      ...(query.participantIds === undefined ? {} : { participantIds: query.participantIds }),
    });
  }

  @Get(':benchId/result')
  result(
    @Param('orgId') orgId: string,
    @Param('benchId') benchId: string,
  ): Promise<EvalBenchResult> {
    return this.exportEvalResult.execute({ orgId, benchId });
  }

  @Get(':benchId/report')
  report(
    @Param('orgId') orgId: string,
    @Param('benchId') benchId: string,
  ): Promise<EvalExperimentReport> {
    return this.getExperimentReport.execute({ orgId, benchId });
  }

  @Get(':benchId/trials/:trialId/trace')
  trace(
    @Param('orgId') orgId: string,
    @Param('benchId') benchId: string,
    @Param('trialId') trialId: string,
    @Query(EvalTrialTraceQuerySchema) query: EvalTrialTraceQuery,
  ): Promise<EvalTrialTrace> {
    return this.getTrialTrace.execute({
      orgId,
      benchId,
      trialId,
      fromSeq: query.fromSeq,
      limit: query.limit,
    });
  }

  @UseGuards(DeskWriteGuard)
  @Post(':benchId/publish')
  @HttpCode(201)
  publish(
    @Param('orgId') orgId: string,
    @Param('benchId') benchId: string,
    @SessionPrincipal() principal: UserPrincipal,
    @Body(PublishEvalScorecardBodySchema) body: PublishEvalScorecardBody,
  ): Promise<PublishEvalScorecardResponse> {
    return this.publishScorecard.execute({ orgId, benchId, principal, body });
  }
}
