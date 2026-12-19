import { CreateEvalExperimentBodySchema } from '@harnesys/contracts';
import type * as EvalLab from 'harnesys';
import { EvalLabValidation } from '../../domain/eval/eval-lab.error.ts';
import { compactParticipantSummary, evalLabDeepLink } from './eval-lab-tools.compact.ts';
import type { EvalLabToolContext } from './eval-lab-tools.service.context.ts';
import {
  originOfScope,
  plannedTrialsOf,
  requireNonEmpty,
  variantIdsOfSnapshot,
  warningsOf,
} from './eval-lab-tools.service.helpers.ts';

function experimentPayload(input: EvalLab.EvalLabCreateExperimentInput, title: string) {
  return {
    title,
    suite: input.suite,
    ...(input.variants === undefined ? {} : { variants: input.variants }),
    ...(input.participants === undefined ? {} : { participants: input.participants }),
    ...(input.repeatCount === undefined ? {} : { repeatCount: input.repeatCount }),
    ...(input.options === undefined ? {} : { options: input.options }),
    ...(input.budget === undefined ? {} : { budget: input.budget }),
    ...(input.iterationOfBenchId === undefined
      ? {}
      : { iterationOfBenchId: input.iterationOfBenchId }),
  };
}

export async function createExperimentOp(
  ctx: EvalLabToolContext,
  scope: EvalLab.CapabilityScope,
  input: EvalLab.EvalLabCreateExperimentInput,
): Promise<EvalLab.EvalLabCreateExperimentResult> {
  const principal = await ctx.principals.resolve(scope);
  if (input.start !== undefined && typeof input.start !== 'boolean') {
    throw new EvalLabValidation('start_invalid');
  }
  const title = requireNonEmpty(input.title, 'title');
  const parsed = CreateEvalExperimentBodySchema.safeParse(experimentPayload(input, title));
  if (!parsed.success) {
    throw new EvalLabValidation('experiment_body_invalid', { issues: parsed.error.issues });
  }
  const body = parsed.data;
  const created = await ctx.createExperimentUseCase.execute({
    orgId: scope.orgId,
    principal,
    title: body.title,
    suite: body.suite,
    ...(body.variants === undefined ? {} : { variants: body.variants }),
    ...(body.participants === undefined ? {} : { participants: body.participants }),
    ...(body.repeatCount === undefined ? {} : { repeatCount: body.repeatCount }),
    ...(body.options === undefined ? {} : { options: body.options }),
    ...(body.budget === undefined ? {} : { budget: body.budget }),
    ...(body.iterationOfBenchId === undefined
      ? {}
      : { iterationOfBenchId: body.iterationOfBenchId }),
    origin: originOfScope(scope),
  });
  const variantIds = variantIdsOfSnapshot(created);
  const plannedTrials = plannedTrialsOf(created);
  await ctx.recordAudit(scope, 'eval.experiment.created', created.bench.id);
  if (input.start === false) {
    return {
      benchId: created.bench.id,
      deepLink: evalLabDeepLink(scope.orgId, created.bench.id),
      status: created.bench.status,
      variantIds,
      participants: created.participants.map(compactParticipantSummary),
      trialCount: plannedTrials,
      warnings: warningsOf(created),
    };
  }
  const started = await ctx.startExperimentUseCase.execute({
    orgId: scope.orgId,
    benchId: created.bench.id,
    principal,
  });
  await ctx.recordAudit(scope, 'eval.experiment.started', created.bench.id);
  const startedVariants = variantIdsOfSnapshot(started);
  return {
    benchId: started.bench.id,
    deepLink: evalLabDeepLink(scope.orgId, started.bench.id),
    status: started.bench.status,
    variantIds: startedVariants.length > 0 ? startedVariants : variantIds,
    participants: started.participants.map(compactParticipantSummary),
    trialCount: started.experiment?.trialCount ?? plannedTrials,
    warnings: warningsOf(started),
  };
}

export async function startExperimentOp(
  ctx: EvalLabToolContext,
  scope: EvalLab.CapabilityScope,
  input: EvalLab.EvalLabStartExperimentInput,
): Promise<EvalLab.EvalLabStartExperimentResult> {
  const principal = await ctx.principals.resolve(scope);
  const benchId = requireNonEmpty(input.benchId, 'benchId');
  const snapshot = await ctx.startExperimentUseCase.execute({
    orgId: scope.orgId,
    benchId,
    principal,
  });
  await ctx.recordAudit(scope, 'eval.experiment.started', benchId);
  return {
    benchId,
    status: snapshot.bench.status,
    trialCount: snapshot.experiment?.trialCount ?? 0,
    warnings: warningsOf(snapshot),
  };
}

export async function rerunExperimentOp(
  ctx: EvalLabToolContext,
  scope: EvalLab.CapabilityScope,
  input: EvalLab.EvalLabRerunExperimentInput,
): Promise<EvalLab.EvalLabStartExperimentResult> {
  const principal = await ctx.principals.resolve(scope);
  const benchId = requireNonEmpty(input.benchId, 'benchId');
  const snapshot = await ctx.startExperimentUseCase.execute({
    orgId: scope.orgId,
    benchId,
    principal,
    rerun: true,
  });
  await ctx.recordAudit(scope, 'eval.experiment.rerun', benchId);
  return {
    benchId,
    status: snapshot.bench.status,
    trialCount: snapshot.experiment?.trialCount ?? 0,
    warnings: warningsOf(snapshot),
  };
}
