import { Inject, Injectable, Logger } from '@harnesys/brix';
import type {
  EvalCaseWorkspace,
  EvalCriterion,
  EvalGradeSkipReason,
  EvalGradeTrialResult,
  EvalScoreDraft,
} from '@harnesys/contracts';
import type {
  EvalArtifactManifest,
  EvalArtifactSummary,
} from '../../domain/eval/eval-artifact.port.ts';
import { EvalArtifactRepositoryPort } from '../../domain/eval/eval-artifact-repository.port.ts';
import { EvalCheckerPort } from '../../domain/eval/eval-checker.port.ts';
import {
  type EvalGradeContext,
  type EvalGradeRequest,
  EvalGraderPort,
  type EvalGraderResult,
} from '../../domain/eval/eval-grader.port.ts';
import { EvalJudgePort } from '../../domain/eval/eval-judge.port.ts';
import { EvalGradeValidation } from '../../domain/eval/eval-lab.error.ts';
import { latestRunOfTrial } from '../../domain/eval/eval-policy.ts';
import { EvalRepositoryPort } from '../../domain/eval/eval-repository.port.ts';
import { EvalScoreRepositoryPort } from '../../domain/eval/eval-score-repository.port.ts';
import { assertEvalScoreDraftValid, hasAutoGradeScores } from '../../domain/eval/eval-scoring.ts';
import {
  artifactPatchOf,
  collectedManifestFromArtifacts,
  initialManifestForWorkspace,
  isGradeableEvalRun,
  isJudgeUnavailableError,
  loadEvalRunAgentContext,
  loadEvalRunMemorySnapshot,
  loadEvalRunTimeline,
} from './eval-grading.helpers.ts';
import { resolveBenchCase, toEvalScoreView } from './eval-score.helpers.ts';
import { loadEvalAggregate } from './eval-snapshot.ts';

export interface EvalGradeTrialServiceInput {
  orgId: string;
  benchId: string;
  trialId: string;
  workspaceDir?: string | null;
  initialManifest?: EvalArtifactManifest;
  collectedManifest?: EvalArtifactManifest;
}

export type { EvalGradeSkipReason, EvalGradeTrialResult };

function pendingJudgeDraft(criterion: EvalCriterion): EvalGraderResult {
  return {
    criterionKey: criterion.id,
    graderKind: 'judge',
    graderId: 'judge',
    graderVersion: 'rubric-v1',
    passed: null,
    score: null,
    confidence: null,
    rationale: 'judge_unavailable',
    evidence: null,
    provenance: { reason: 'judge_unavailable' },
  };
}

function skippedResult(
  input: EvalGradeTrialServiceInput,
  runId: string,
  reason: EvalGradeSkipReason,
  judgeUnavailable = false,
): EvalGradeTrialResult {
  return {
    benchId: input.benchId,
    trialId: input.trialId,
    runId,
    graded: false,
    skippedReason: reason,
    judgeUnavailable,
    scores: [],
  };
}

@Injectable()
export class EvalGradingService implements EvalGraderPort {
  private readonly log: Logger;

  constructor(
    private readonly repository: EvalRepositoryPort,
    private readonly scores: EvalScoreRepositoryPort,
    private readonly artifacts: EvalArtifactRepositoryPort,
    private readonly checker: EvalCheckerPort,
    private readonly judge: EvalJudgePort,
    @Inject(Logger) logger: Logger,
  ) {
    this.log = logger.child('eval-grading');
  }

  async grade(request: EvalGradeRequest): Promise<EvalGraderResult[]> {
    const checkerCriteria = request.criteria.filter((criterion) => criterion.kind !== 'judge');
    const judgeCriteria = request.criteria.filter((criterion) => criterion.kind === 'judge');
    const drafts: EvalGraderResult[] = [];
    if (checkerCriteria.length > 0) {
      const context: EvalGradeContext = {
        orgId: request.orgId,
        benchId: request.benchId,
        trialId: request.trialId,
        runId: request.runId,
        caseId: request.caseId,
        prompt: request.prompt,
        criteria: checkerCriteria,
        run: request.run,
        artifacts: request.artifacts,
        workspaceDir: request.workspaceDir,
        memorySnapshot: request.memorySnapshot ?? null,
      };
      drafts.push(...(await this.checker.check(context)));
    }
    if (judgeCriteria.length > 0) {
      try {
        const judged = await this.judge.judge({
          orgId: request.orgId,
          benchId: request.benchId,
          trialId: request.trialId,
          runId: request.runId,
          caseId: request.caseId,
          prompt: request.prompt,
          criteria: judgeCriteria,
          scoring: request.scoring,
          finalText: request.run.finalText,
          artifactPatch: artifactPatchOf(request.artifacts.collected),
          timeline: request.timeline,
          ...(request.agentContext === undefined ? {} : { agentContext: request.agentContext }),
        });
        if (judged.length === 0) {
          drafts.push(...judgeCriteria.map(pendingJudgeDraft));
        } else {
          drafts.push(...judged);
        }
      } catch (error) {
        if (!isJudgeUnavailableError(error)) {
          throw error;
        }
        this.log.warn(
          { orgId: request.orgId, benchId: request.benchId, trialId: request.trialId },
          'eval judge unavailable; criteria remain pending',
        );
        drafts.push(...judgeCriteria.map(pendingJudgeDraft));
      }
    }
    return drafts;
  }

  async gradeTrial(input: EvalGradeTrialServiceInput): Promise<EvalGradeTrialResult> {
    const aggregate = await loadEvalAggregate(this.repository, input.orgId, input.benchId);
    const trials = await this.repository.getTrials(input.orgId, input.benchId);
    const trial = trials.find((item) => item.id === input.trialId);
    if (trial === undefined) {
      throw new EvalGradeValidation('trial_not_found', {
        benchId: input.benchId,
        trialId: input.trialId,
      });
    }
    const run = latestRunOfTrial(aggregate.runs, trial.id);
    if (run === null) {
      throw new EvalGradeValidation('run_not_found', {
        benchId: input.benchId,
        trialId: input.trialId,
      });
    }
    const existing = await this.scores.listScores(input.orgId, input.benchId, { runId: run.id });
    if (hasAutoGradeScores(existing, run.id)) {
      return skippedResult(input, run.id, 'auto_scores_exist');
    }
    if (!isGradeableEvalRun(run)) {
      return skippedResult(input, run.id, 'run_not_completed');
    }
    const resolvedCase = resolveBenchCase(aggregate.bench, trial.caseId);
    if (resolvedCase === null) {
      throw new EvalGradeValidation('case_not_found', {
        benchId: input.benchId,
        trialId: input.trialId,
        caseId: trial.caseId,
      });
    }
    if (resolvedCase.criteria.length === 0) {
      return skippedResult(input, run.id, 'no_criteria');
    }
    const artifacts = await this.resolveArtifacts(input, run.id, resolvedCase.workspace);
    const timeline = await loadEvalRunTimeline(this.repository, input.orgId, input.benchId, run.id);
    const memorySnapshot = await loadEvalRunMemorySnapshot(
      this.repository,
      input.orgId,
      input.benchId,
      run.id,
    );
    const agentContext = await loadEvalRunAgentContext(
      this.repository,
      input.orgId,
      input.benchId,
      run.id,
    );
    const request: EvalGradeRequest = {
      orgId: input.orgId,
      benchId: input.benchId,
      trialId: trial.id,
      runId: run.id,
      caseId: trial.caseId,
      prompt: resolvedCase.prompt,
      criteria: resolvedCase.criteria,
      scoring: resolvedCase.scoring,
      run: {
        status: run.status,
        finalText: run.finalText,
        stats: run.stats,
        error: run.error,
      },
      artifacts,
      workspaceDir: input.workspaceDir ?? null,
      memorySnapshot,
      timeline,
      agentContext,
    };
    const results = await this.grade(request);
    const drafts: EvalScoreDraft[] = [];
    let judgeUnavailable = false;
    for (const result of results) {
      if (isPendingJudgeResult(result)) {
        judgeUnavailable = true;
        continue;
      }
      drafts.push(assertDraftForCriteria(result, resolvedCase.criteria));
    }
    if (drafts.length === 0) {
      return skippedResult(
        input,
        run.id,
        judgeUnavailable ? 'judge_unavailable' : 'no_scores',
        judgeUnavailable,
      );
    }
    const appended = await this.scores.appendScores(
      input.orgId,
      input.benchId,
      trial.id,
      run.id,
      drafts,
    );
    return {
      benchId: input.benchId,
      trialId: trial.id,
      runId: run.id,
      graded: true,
      skippedReason: null,
      judgeUnavailable,
      scores: appended.map(toEvalScoreView),
    };
  }

  private async resolveArtifacts(
    input: EvalGradeTrialServiceInput,
    runId: string,
    workspace: EvalCaseWorkspace,
  ): Promise<EvalArtifactSummary> {
    const initial = input.initialManifest ?? initialManifestForWorkspace(workspace);
    if (input.collectedManifest !== undefined) {
      return { initial, collected: input.collectedManifest };
    }
    const rows = await this.artifacts.listArtifacts(input.orgId, input.benchId, { runId });
    return {
      initial,
      collected: collectedManifestFromArtifacts(
        rows.filter((row) => row.runId === runId && row.trialId === input.trialId),
      ),
    };
  }
}

function isPendingJudgeResult(result: EvalGraderResult): boolean {
  return result.graderKind === 'judge' && result.passed === null && result.score === null;
}

function assertDraftForCriteria(
  draft: EvalScoreDraft,
  criteria: readonly EvalCriterion[],
): EvalScoreDraft {
  if (!criteria.some((criterion) => criterion.id === draft.criterionKey)) {
    throw new EvalGradeValidation('criterion_key_unknown', {
      criterionKey: draft.criterionKey,
    });
  }
  return assertEvalScoreDraftValid(draft);
}
