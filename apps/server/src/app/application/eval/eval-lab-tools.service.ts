import { Injectable } from '@harnesys/brix';
import { CreateEvalExperimentBodySchema } from '@harnesys/contracts';
import {
  type CapabilityScope,
  type EvalLabCancelExperimentInput,
  type EvalLabCancelExperimentResult,
  type EvalLabCompareVariantsInput,
  type EvalLabCompareVariantsResult,
  type EvalLabCreateExperimentInput,
  type EvalLabCreateExperimentResult,
  type EvalLabCreateVariantInput,
  type EvalLabCreateVariantResult,
  type EvalLabGetExperimentInput,
  type EvalLabGetExperimentResult,
  type EvalLabGetTrialTraceInput,
  type EvalLabGetTrialTraceResult,
  type EvalLabListExperimentsInput,
  type EvalLabListExperimentsResult,
  type EvalLabListPresetsInput,
  type EvalLabListPresetsResult,
  type EvalLabListVariantsInput,
  type EvalLabListVariantsResult,
  type EvalLabStartExperimentInput,
  type EvalLabStartExperimentResult,
  EvalLabToolsPort,
} from 'harnesys';
import { EvalLabValidation } from '../../domain/eval/eval-lab.error.ts';
import { OrgAudit } from '../../domain/fleet/org-audit.port.ts';
import { orgAuditRow } from '../fleet/org-audit-row.ts';
import { CancelEvalBenchUseCase } from './cancel-eval-bench.use-case.ts';
import { CompareEvalVariantsUseCase } from './compare-eval-variants.use-case.ts';
import { CreateEvalExperimentUseCase } from './create-eval-experiment.use-case.ts';
import { CreateEvalVariantUseCase } from './create-eval-variant.use-case.ts';
import { EvalLabPrincipalResolver } from './eval-lab-principal.resolver.ts';
import {
  compactExperimentSummary,
  compactPreset,
  compactVariantSummary,
  EVAL_LAB_TOOL_DEFAULT_EVENTS,
  EVAL_LAB_TOOL_MAX_EVENTS,
  EVAL_LAB_TOOL_MAX_EXPERIMENTS,
  EVAL_LAB_TOOL_MAX_PRESETS,
  EVAL_LAB_TOOL_MAX_VARIANTS,
  EVAL_LAB_TOOL_MIN_EVENTS,
  evalLabDeepLink,
} from './eval-lab-tools.compact.ts';
import {
  compactComparison,
  compactExperimentReport,
  compactTrialTrace,
  variantIdForParticipant,
} from './eval-lab-tools.mapping.ts';
import {
  isUuid,
  originOfScope,
  plannedTrialsOf,
  requireNonEmpty,
  variantIdsOfSnapshot,
  warningsOf,
} from './eval-lab-tools.service.helpers.ts';
import { GetEvalExperimentReportUseCase } from './get-eval-experiment-report.use-case.ts';
import { GetEvalTrialTraceUseCase } from './get-eval-trial-trace.use-case.ts';
import { ListEvalBenchesUseCase } from './list-eval-benches.use-case.ts';
import { ListEvalPresetsUseCase } from './list-eval-presets.use-case.ts';
import { ListEvalVariantsUseCase } from './list-eval-variants.use-case.ts';
import { StartEvalBenchUseCase } from './start-eval-bench.use-case.ts';

@Injectable()
export class EvalLabToolsService extends EvalLabToolsPort {
  constructor(
    private readonly listPresetsUseCase: ListEvalPresetsUseCase,
    private readonly listVariantsUseCase: ListEvalVariantsUseCase,
    private readonly createVariantUseCase: CreateEvalVariantUseCase,
    private readonly createExperimentUseCase: CreateEvalExperimentUseCase,
    private readonly startExperimentUseCase: StartEvalBenchUseCase,
    private readonly getReportUseCase: GetEvalExperimentReportUseCase,
    private readonly compareUseCase: CompareEvalVariantsUseCase,
    private readonly getTraceUseCase: GetEvalTrialTraceUseCase,
    private readonly cancelExperimentUseCase: CancelEvalBenchUseCase,
    private readonly listExperimentsUseCase: ListEvalBenchesUseCase,
    private readonly principals: EvalLabPrincipalResolver,
    private readonly audit: OrgAudit,
  ) {
    super();
  }

  override async listPresets(
    scope: CapabilityScope,
    input: EvalLabListPresetsInput,
  ): Promise<EvalLabListPresetsResult> {
    let tag: string | undefined;
    if (input.tag !== undefined) {
      if (typeof input.tag !== 'string') {
        throw new EvalLabValidation('tag_invalid');
      }
      tag = input.tag.trim();
      if (tag.length === 0 || tag.length > 64) {
        throw new EvalLabValidation('tag_invalid');
      }
    }
    const response = await this.listPresetsUseCase.execute({ orgId: scope.orgId });
    const presets = response.items
      .filter((preset) => tag === undefined || preset.tags.includes(tag))
      .slice(0, EVAL_LAB_TOOL_MAX_PRESETS)
      .map(compactPreset);
    return { presets };
  }

  override async listVariants(
    scope: CapabilityScope,
    input: EvalLabListVariantsInput,
  ): Promise<EvalLabListVariantsResult> {
    if (
      input.agentId !== undefined &&
      (typeof input.agentId !== 'string' || !isUuid(input.agentId))
    ) {
      throw new EvalLabValidation('agent_id_invalid');
    }
    const response = await this.listVariantsUseCase.execute({
      orgId: scope.orgId,
      ...(input.agentId === undefined ? {} : { sourceAgentId: input.agentId }),
    });
    return {
      variants: response.items.slice(0, EVAL_LAB_TOOL_MAX_VARIANTS).map(compactVariantSummary),
    };
  }

  override async createVariant(
    scope: CapabilityScope,
    input: EvalLabCreateVariantInput,
  ): Promise<EvalLabCreateVariantResult> {
    const principal = await this.principals.resolve(scope);
    const name = requireNonEmpty(input.name, 'name');
    const variant = await this.createVariantUseCase.execute({
      orgId: scope.orgId,
      principal,
      name,
      source: input.source,
      ...(input.patch === undefined ? {} : { patch: input.patch }),
    });
    await this.recordAudit(scope, 'eval.variant.created', variant.id);
    return { variantId: variant.id, hash: variant.hash, name: variant.name };
  }

  override async createExperiment(
    scope: CapabilityScope,
    input: EvalLabCreateExperimentInput,
  ): Promise<EvalLabCreateExperimentResult> {
    const principal = await this.principals.resolve(scope);
    if (input.start !== undefined && typeof input.start !== 'boolean') {
      throw new EvalLabValidation('start_invalid');
    }
    const title = requireNonEmpty(input.title, 'title');
    const parsed = CreateEvalExperimentBodySchema.safeParse({
      title,
      suite: input.suite,
      variants: input.variants,
      ...(input.repeatCount === undefined ? {} : { repeatCount: input.repeatCount }),
      ...(input.options === undefined ? {} : { options: input.options }),
      ...(input.budget === undefined ? {} : { budget: input.budget }),
      ...(input.iterationOfBenchId === undefined
        ? {}
        : { iterationOfBenchId: input.iterationOfBenchId }),
    });
    if (!parsed.success) {
      throw new EvalLabValidation('experiment_body_invalid', { issues: parsed.error.issues });
    }
    const body = parsed.data;
    const origin = originOfScope(scope);
    const created = await this.createExperimentUseCase.execute({
      orgId: scope.orgId,
      principal,
      title: body.title,
      suite: body.suite,
      variants: body.variants,
      ...(body.repeatCount === undefined ? {} : { repeatCount: body.repeatCount }),
      ...(body.options === undefined ? {} : { options: body.options }),
      ...(body.budget === undefined ? {} : { budget: body.budget }),
      ...(body.iterationOfBenchId === undefined
        ? {}
        : { iterationOfBenchId: body.iterationOfBenchId }),
      origin,
    });
    const variantIds = variantIdsOfSnapshot(created);
    const plannedTrials = plannedTrialsOf(created);
    await this.recordAudit(scope, 'eval.experiment.created', created.bench.id);
    if (input.start === false) {
      return {
        benchId: created.bench.id,
        deepLink: evalLabDeepLink(scope.orgId, created.bench.id),
        status: created.bench.status,
        variantIds,
        trialCount: plannedTrials,
        warnings: warningsOf(created),
      };
    }
    const started = await this.startExperimentUseCase.execute({
      orgId: scope.orgId,
      benchId: created.bench.id,
      principal,
    });
    await this.recordAudit(scope, 'eval.experiment.started', created.bench.id);
    return {
      benchId: started.bench.id,
      deepLink: evalLabDeepLink(scope.orgId, started.bench.id),
      status: started.bench.status,
      variantIds:
        variantIdsOfSnapshot(started).length > 0 ? variantIdsOfSnapshot(started) : variantIds,
      trialCount: started.experiment?.trialCount ?? plannedTrials,
      warnings: warningsOf(started),
    };
  }

  override async startExperiment(
    scope: CapabilityScope,
    input: EvalLabStartExperimentInput,
  ): Promise<EvalLabStartExperimentResult> {
    const principal = await this.principals.resolve(scope);
    const benchId = requireNonEmpty(input.benchId, 'benchId');
    const snapshot = await this.startExperimentUseCase.execute({
      orgId: scope.orgId,
      benchId,
      principal,
    });
    await this.recordAudit(scope, 'eval.experiment.started', benchId);
    return {
      benchId,
      status: snapshot.bench.status,
      trialCount: snapshot.experiment?.trialCount ?? 0,
      warnings: warningsOf(snapshot),
    };
  }

  override async getExperiment(
    scope: CapabilityScope,
    input: EvalLabGetExperimentInput,
  ): Promise<EvalLabGetExperimentResult> {
    const benchId = requireNonEmpty(input.benchId, 'benchId');
    if (input.includeTrials !== undefined && typeof input.includeTrials !== 'boolean') {
      throw new EvalLabValidation('include_trials_invalid');
    }
    const report = await this.getReportUseCase.execute({ orgId: scope.orgId, benchId });
    return compactExperimentReport(report, input.includeTrials === true);
  }

  override async compareVariants(
    scope: CapabilityScope,
    input: EvalLabCompareVariantsInput,
  ): Promise<EvalLabCompareVariantsResult> {
    const benchId = requireNonEmpty(input.benchId, 'benchId');
    if (
      input.participantIds !== undefined &&
      (!Array.isArray(input.participantIds) ||
        input.participantIds.some((id) => typeof id !== 'string'))
    ) {
      throw new EvalLabValidation('participant_ids_invalid');
    }
    const response = await this.compareUseCase.execute({
      orgId: scope.orgId,
      benchId,
      ...(input.participantIds === undefined
        ? {}
        : { participantIds: input.participantIds.slice(0, 16) }),
    });
    return compactComparison(response);
  }

  override async getTrialTrace(
    scope: CapabilityScope,
    input: EvalLabGetTrialTraceInput,
  ): Promise<EvalLabGetTrialTraceResult> {
    const benchId = requireNonEmpty(input.benchId, 'benchId');
    const trialId = requireNonEmpty(input.trialId, 'trialId');
    const maxEvents = input.maxEvents ?? EVAL_LAB_TOOL_DEFAULT_EVENTS;
    if (
      !Number.isInteger(maxEvents) ||
      maxEvents < EVAL_LAB_TOOL_MIN_EVENTS ||
      maxEvents > EVAL_LAB_TOOL_MAX_EVENTS
    ) {
      throw new EvalLabValidation('max_events_out_of_range', {
        min: EVAL_LAB_TOOL_MIN_EVENTS,
        max: EVAL_LAB_TOOL_MAX_EVENTS,
      });
    }
    const [trace, report] = await Promise.all([
      this.getTraceUseCase.execute({
        orgId: scope.orgId,
        benchId,
        trialId,
        fromSeq: 0,
        limit: maxEvents,
      }),
      this.getReportUseCase.execute({ orgId: scope.orgId, benchId }),
    ]);
    const variantId = variantIdForParticipant(report, trace.trial.participantId);
    const hints = report.diagnosis.hints.filter((hint) => hint.trialIds.includes(trialId));
    return compactTrialTrace(trace, variantId, hints);
  }

  override async cancelExperiment(
    scope: CapabilityScope,
    input: EvalLabCancelExperimentInput,
  ): Promise<EvalLabCancelExperimentResult> {
    const benchId = requireNonEmpty(input.benchId, 'benchId');
    const snapshot = await this.cancelExperimentUseCase.execute({ orgId: scope.orgId, benchId });
    await this.recordAudit(scope, 'eval.experiment.cancelled', benchId);
    return { benchId, status: snapshot.bench.status };
  }

  override async listExperiments(
    scope: CapabilityScope,
    input: EvalLabListExperimentsInput,
  ): Promise<EvalLabListExperimentsResult> {
    const limit = input.limit ?? 10;
    if (!Number.isInteger(limit) || limit < 1 || limit > EVAL_LAB_TOOL_MAX_EXPERIMENTS) {
      throw new EvalLabValidation('limit_out_of_range', {
        min: 1,
        max: EVAL_LAB_TOOL_MAX_EXPERIMENTS,
      });
    }
    const response = await this.listExperimentsUseCase.execute({ orgId: scope.orgId });
    return {
      items: response.items
        .slice(0, limit)
        .map((item) => compactExperimentSummary(item, scope.orgId)),
    };
  }

  private async recordAudit(
    scope: CapabilityScope,
    action: string,
    resource: string,
  ): Promise<void> {
    await this.audit.append(
      scope.orgId,
      orgAuditRow(new Date().toISOString(), {
        actorKind: 'agent',
        actorId: scope.agentId.length > 0 ? scope.agentId : '_',
        viaNodeId: null,
        action,
        resource,
        result: 'ok',
      }),
    );
  }
}
