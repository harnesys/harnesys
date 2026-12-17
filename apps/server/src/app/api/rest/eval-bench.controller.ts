import type { BrixContext } from '@harnesys/brix';
import {
  Body,
  Controller,
  Ctx,
  Delete,
  Get,
  HttpCode,
  Logger,
  Param,
  Patch,
  Post,
  Put,
  Query,
  UseGuards,
} from '@harnesys/brix';
import type {
  AddEvalParticipantBody,
  CreateEvalBenchBody,
  CreateEvalExperimentBody,
  EvalBenchListResponse,
  EvalBenchSnapshot,
  EvalEventsQuery,
  EvalExternalRunnersResponse,
  EvalRunnerModelsResponse,
  EvalTrialScoresResponse,
  GradeEvalTrialBody,
  GradeEvalTrialResponse,
  RecordHumanEvalScoreBody,
  SetEvalVerdictBody,
  UpdateEvalBenchBody,
} from '@harnesys/contracts';
import {
  AddEvalParticipantBodySchema,
  CreateEvalBenchBodySchema,
  CreateEvalExperimentBodySchema,
  EvalEventsQuerySchema,
  GradeEvalTrialBodySchema,
  RecordHumanEvalScoreBodySchema,
  SetEvalVerdictBodySchema,
  UpdateEvalBenchBodySchema,
} from '@harnesys/contracts';
import { AddEvalParticipantUseCase } from '../../application/eval/add-eval-participant.use-case.ts';
import { CancelEvalBenchUseCase } from '../../application/eval/cancel-eval-bench.use-case.ts';
import { CancelEvalParticipantUseCase } from '../../application/eval/cancel-eval-participant.use-case.ts';
import { CreateEvalBenchUseCase } from '../../application/eval/create-eval-bench.use-case.ts';
import { CreateEvalExperimentUseCase } from '../../application/eval/create-eval-experiment.use-case.ts';
import { DeleteEvalBenchUseCase } from '../../application/eval/delete-eval-bench.use-case.ts';
import { GetEvalBenchUseCase } from '../../application/eval/get-eval-bench.use-case.ts';
import { GetEvalTrialScoresUseCase } from '../../application/eval/get-eval-trial-scores.use-case.ts';
import { GradeEvalTrialUseCase } from '../../application/eval/grade-eval-trial.use-case.ts';
import { ListEvalBenchesUseCase } from '../../application/eval/list-eval-benches.use-case.ts';
import {
  ListEvalRunnerModelsUseCase,
  ListEvalRunnersUseCase,
} from '../../application/eval/list-eval-runners.use-case.ts';
import { RecordHumanEvalScoreUseCase } from '../../application/eval/record-human-eval-score.use-case.ts';
import { RemoveEvalParticipantUseCase } from '../../application/eval/remove-eval-participant.use-case.ts';
import { ResetEvalBenchUseCase } from '../../application/eval/reset-eval-bench.use-case.ts';
import { RetryEvalTrialUseCase } from '../../application/eval/retry-eval-trial.use-case.ts';
import { RunEvalParticipantUseCase } from '../../application/eval/run-eval-participant.use-case.ts';
import { SetEvalVerdictUseCase } from '../../application/eval/set-eval-verdict.use-case.ts';
import { StartEvalBenchUseCase } from '../../application/eval/start-eval-bench.use-case.ts';
import { StreamEvalEventsUseCase } from '../../application/eval/stream-eval-events.use-case.ts';
import { UpdateEvalBenchUseCase } from '../../application/eval/update-eval-bench.use-case.ts';
import type { UserPrincipal } from '../../domain/identity/principal.ts';
import { DeskReadGuard, DeskWriteGuard } from '../guards/desk-access.guard.ts';
import { OrgAccessGuard } from '../guards/org-access.guard.ts';
import { SessionPrincipal } from '../guards/session.guard.ts';
import { parseEventsCursor, streamEvalSse } from './eval-bench-sse.ts';
@UseGuards(OrgAccessGuard, DeskReadGuard)
@Controller('orgs/:orgId/evals')
export class EvalBenchController {
  constructor(
    private readonly listEvalBenches: ListEvalBenchesUseCase,
    private readonly createEvalBench: CreateEvalBenchUseCase,
    private readonly listEvalRunners: ListEvalRunnersUseCase,
    private readonly listEvalRunnerModels: ListEvalRunnerModelsUseCase,
    private readonly getEvalBench: GetEvalBenchUseCase,
    private readonly updateEvalBench: UpdateEvalBenchUseCase,
    private readonly addEvalParticipant: AddEvalParticipantUseCase,
    private readonly removeEvalParticipant: RemoveEvalParticipantUseCase,
    private readonly startEvalBench: StartEvalBenchUseCase,
    private readonly runEvalParticipant: RunEvalParticipantUseCase,
    private readonly retryEvalTrial: RetryEvalTrialUseCase,
    private readonly cancelEvalParticipant: CancelEvalParticipantUseCase,
    private readonly cancelEvalBench: CancelEvalBenchUseCase,
    private readonly setEvalVerdict: SetEvalVerdictUseCase,
    private readonly deleteEvalBench: DeleteEvalBenchUseCase,
    private readonly resetEvalBench: ResetEvalBenchUseCase,
    private readonly streamEvalEvents: StreamEvalEventsUseCase,
    private readonly createEvalExperiment: CreateEvalExperimentUseCase,
    private readonly gradeEvalTrial: GradeEvalTrialUseCase,
    private readonly getEvalTrialScores: GetEvalTrialScoresUseCase,
    private readonly recordHumanEvalScore: RecordHumanEvalScoreUseCase,
    private readonly logger: Logger,
  ) {}
  @Get()
  list(@Param('orgId') orgId: string): Promise<EvalBenchListResponse> {
    return this.listEvalBenches.execute({ orgId });
  }
  @UseGuards(DeskWriteGuard)
  @Post()
  @HttpCode(201)
  create(
    @Param('orgId') orgId: string,
    @SessionPrincipal() principal: UserPrincipal,
    @Body(CreateEvalBenchBodySchema) body: CreateEvalBenchBody,
  ): Promise<EvalBenchSnapshot> {
    return this.createEvalBench.execute({
      orgId,
      principal,
      title: body.title,
      prompt: body.prompt,
      repeatCount: body.repeatCount,
      options: body.options,
      budget: body.budget,
    });
  }
  @Get('runners')
  runners(): Promise<EvalExternalRunnersResponse> {
    return this.listEvalRunners.execute();
  }
  @Get('runners/:runnerId/models')
  runnerModels(@Param('runnerId') runnerId: string): Promise<EvalRunnerModelsResponse> {
    return this.listEvalRunnerModels.execute({ runnerId });
  }
  @UseGuards(DeskWriteGuard)
  @Post('experiments')
  @HttpCode(201)
  createExperiment(
    @Param('orgId') orgId: string,
    @SessionPrincipal() principal: UserPrincipal,
    @Body(CreateEvalExperimentBodySchema) body: CreateEvalExperimentBody,
  ): Promise<EvalBenchSnapshot> {
    return this.createEvalExperiment.execute({ orgId, principal, ...body });
  }
  @Get(':benchId')
  get(
    @Param('orgId') orgId: string,
    @Param('benchId') benchId: string,
  ): Promise<EvalBenchSnapshot> {
    return this.getEvalBench.execute({ orgId, benchId });
  }
  @UseGuards(DeskWriteGuard)
  @Patch(':benchId')
  @HttpCode(200)
  update(
    @Param('orgId') orgId: string,
    @Param('benchId') benchId: string,
    @SessionPrincipal() principal: UserPrincipal,
    @Body(UpdateEvalBenchBodySchema) body: UpdateEvalBenchBody,
  ): Promise<EvalBenchSnapshot> {
    return this.updateEvalBench.execute({
      orgId,
      benchId,
      principal,
      ...(body.title === undefined ? {} : { title: body.title }),
      ...(body.prompt === undefined ? {} : { prompt: body.prompt }),
    });
  }
  @UseGuards(DeskWriteGuard)
  @Post(':benchId/grade')
  @HttpCode(200)
  grade(
    @Param('orgId') orgId: string,
    @Param('benchId') benchId: string,
    @Body(GradeEvalTrialBodySchema) body: GradeEvalTrialBody,
  ): Promise<GradeEvalTrialResponse> {
    return this.gradeEvalTrial.execute({ orgId, benchId, trialId: body.trialId });
  }
  @Get(':benchId/scores')
  scores(
    @Param('orgId') orgId: string,
    @Param('benchId') benchId: string,
  ): Promise<EvalTrialScoresResponse> {
    return this.getEvalTrialScores.execute({ orgId, benchId });
  }
  @UseGuards(DeskWriteGuard)
  @Post(':benchId/trials/:trialId/scores')
  @HttpCode(200)
  recordScore(
    @Param('orgId') orgId: string,
    @Param('benchId') benchId: string,
    @Param('trialId') trialId: string,
    @SessionPrincipal() principal: UserPrincipal,
    @Body(RecordHumanEvalScoreBodySchema) body: RecordHumanEvalScoreBody,
  ): Promise<EvalTrialScoresResponse> {
    return this.recordHumanEvalScore.execute({
      orgId,
      benchId,
      trialId,
      principal,
      criterionKey: body.criterionKey,
      passed: body.passed,
      score: body.score,
      notes: body.notes,
    });
  }
  @UseGuards(DeskWriteGuard)
  @Post(':benchId/participants')
  @HttpCode(201)
  addParticipant(
    @Param('orgId') orgId: string,
    @Param('benchId') benchId: string,
    @Body(AddEvalParticipantBodySchema) body: AddEvalParticipantBody,
  ): Promise<EvalBenchSnapshot> {
    return this.addEvalParticipant.execute({
      orgId,
      benchId,
      target: body.target,
    });
  }
  @UseGuards(DeskWriteGuard)
  @Delete(':benchId/participants/:participantId')
  @HttpCode(200)
  removeParticipant(
    @Param('orgId') orgId: string,
    @Param('benchId') benchId: string,
    @Param('participantId') participantId: string,
  ): Promise<EvalBenchSnapshot> {
    return this.removeEvalParticipant.execute({
      orgId,
      benchId,
      participantId,
    });
  }
  @UseGuards(DeskWriteGuard)
  @Post(':benchId/start')
  @HttpCode(200)
  start(
    @Param('orgId') orgId: string,
    @Param('benchId') benchId: string,
    @SessionPrincipal() principal: UserPrincipal,
  ): Promise<EvalBenchSnapshot> {
    return this.startEvalBench.execute({ orgId, benchId, principal });
  }
  @UseGuards(DeskWriteGuard)
  @Post(':benchId/participants/:participantId/run')
  @HttpCode(200)
  runParticipant(
    @Param('orgId') orgId: string,
    @Param('benchId') benchId: string,
    @Param('participantId') participantId: string,
    @SessionPrincipal() principal: UserPrincipal,
  ): Promise<EvalBenchSnapshot> {
    return this.runEvalParticipant.execute({
      orgId,
      benchId,
      participantId,
      principal,
    });
  }
  @UseGuards(DeskWriteGuard)
  @Post(':benchId/trials/:trialId/run')
  @HttpCode(200)
  runTrial(
    @Param('orgId') orgId: string,
    @Param('benchId') benchId: string,
    @Param('trialId') trialId: string,
    @SessionPrincipal() principal: UserPrincipal,
  ): Promise<EvalBenchSnapshot> {
    return this.retryEvalTrial.execute({
      orgId,
      benchId,
      trialId,
      principal,
    });
  }
  @UseGuards(DeskWriteGuard)
  @Post(':benchId/participants/:participantId/cancel')
  @HttpCode(200)
  cancelParticipant(
    @Param('orgId') orgId: string,
    @Param('benchId') benchId: string,
    @Param('participantId') participantId: string,
  ): Promise<EvalBenchSnapshot> {
    return this.cancelEvalParticipant.execute({
      orgId,
      benchId,
      participantId,
    });
  }
  @UseGuards(DeskWriteGuard)
  @Post(':benchId/cancel')
  @HttpCode(200)
  cancel(
    @Param('orgId') orgId: string,
    @Param('benchId') benchId: string,
  ): Promise<EvalBenchSnapshot> {
    return this.cancelEvalBench.execute({ orgId, benchId });
  }
  @UseGuards(DeskWriteGuard)
  @Put(':benchId/verdict')
  setVerdict(
    @Param('orgId') orgId: string,
    @Param('benchId') benchId: string,
    @Body(SetEvalVerdictBodySchema) body: SetEvalVerdictBody,
  ): Promise<EvalBenchSnapshot> {
    return this.setEvalVerdict.execute({
      orgId,
      benchId,
      outcome: body.outcome,
      winnerParticipantId: body.winnerParticipantId ?? null,
      notes: body.notes,
    });
  }
  @UseGuards(DeskWriteGuard)
  @Post(':benchId/reset')
  @HttpCode(200)
  reset(
    @Param('orgId') orgId: string,
    @Param('benchId') benchId: string,
  ): Promise<EvalBenchSnapshot> {
    return this.resetEvalBench.execute({ orgId, benchId });
  }
  @UseGuards(DeskWriteGuard)
  @Delete(':benchId')
  @HttpCode(200)
  async remove(
    @Param('orgId') orgId: string,
    @Param('benchId') benchId: string,
  ): Promise<{ ok: true }> {
    await this.deleteEvalBench.execute({ orgId, benchId });
    return { ok: true };
  }

  @Get(':benchId/events')
  async events(
    @Param('orgId') orgId: string,
    @Param('benchId') benchId: string,
    @Query(EvalEventsQuerySchema) query: EvalEventsQuery,
    @Ctx() ctx: BrixContext,
  ): Promise<Response> {
    const fromSeq = parseEventsCursor(ctx.req.header('Last-Event-ID'), query.fromSeq);
    const signal = ctx.req.raw.signal;
    const iterable = await this.streamEvalEvents.execute({
      orgId,
      benchId,
      fromSeq,
      signal,
    });
    return streamEvalSse(benchId, iterable, signal, this.logger);
  }
}
