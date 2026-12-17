import { Controller, Get, Param, Query, UseGuards } from '@harnesys/brix';
import type {
  EvalScorecardListQuery,
  EvalScorecardsResponse,
  GetEvalScorecardResponse,
} from '@harnesys/contracts';
import { EvalScorecardListQuerySchema } from '@harnesys/contracts';
import { GetEvalScorecardUseCase } from '../../application/eval/get-eval-scorecard.use-case.ts';
import { ListEvalScorecardsUseCase } from '../../application/eval/list-eval-scorecards.use-case.ts';
import { DeskReadGuard } from '../guards/desk-access.guard.ts';
import { OrgAccessGuard } from '../guards/org-access.guard.ts';

@UseGuards(OrgAccessGuard, DeskReadGuard)
@Controller('orgs/:orgId/evals/scorecards')
export class EvalScorecardController {
  constructor(
    private readonly listEvalScorecards: ListEvalScorecardsUseCase,
    private readonly getEvalScorecard: GetEvalScorecardUseCase,
  ) {}

  @Get()
  list(
    @Param('orgId') orgId: string,
    @Query(EvalScorecardListQuerySchema) query: EvalScorecardListQuery,
  ): Promise<EvalScorecardsResponse> {
    return this.listEvalScorecards.execute({ orgId, filter: query });
  }

  @Get(':scorecardId')
  get(
    @Param('orgId') orgId: string,
    @Param('scorecardId') scorecardId: string,
  ): Promise<GetEvalScorecardResponse> {
    return this.getEvalScorecard.execute({ orgId, scorecardId });
  }
}
