import type { EvalParticipantTarget } from '@harnesys/contracts';
import type * as EvalLab from 'harnesys';
import { compactParticipantSummary } from './eval-lab-tools.compact.ts';
import type { EvalLabToolContext } from './eval-lab-tools.service.context.ts';
import { requireNonEmpty } from './eval-lab-tools.service.helpers.ts';

export async function addParticipantOp(
  ctx: EvalLabToolContext,
  scope: EvalLab.CapabilityScope,
  input: EvalLab.EvalLabAddParticipantInput,
): Promise<EvalLab.EvalLabParticipantMutationResult> {
  const benchId = requireNonEmpty(input.benchId, 'benchId');
  const snapshot = await ctx.addParticipantUseCase.execute({
    orgId: scope.orgId,
    benchId,
    target: input.target as EvalParticipantTarget,
    ...(input.label === undefined ? {} : { label: input.label }),
  });
  await ctx.recordAudit(scope, 'eval.participant.added', benchId);
  return {
    benchId,
    status: snapshot.bench.status,
    participants: snapshot.participants.map(compactParticipantSummary),
  };
}

export async function updateParticipantOp(
  ctx: EvalLabToolContext,
  scope: EvalLab.CapabilityScope,
  input: EvalLab.EvalLabUpdateParticipantInput,
): Promise<EvalLab.EvalLabParticipantMutationResult> {
  const principal = await ctx.principals.resolve(scope);
  const benchId = requireNonEmpty(input.benchId, 'benchId');
  const participantId = requireNonEmpty(input.participantId, 'participantId');
  const snapshot = await ctx.updateParticipantUseCase.execute({
    orgId: scope.orgId,
    benchId,
    participantId,
    principal,
    target: input.target as EvalParticipantTarget,
    ...(input.label === undefined ? {} : { label: input.label }),
  });
  await ctx.recordAudit(scope, 'eval.participant.updated', participantId);
  return {
    benchId,
    status: snapshot.bench.status,
    participants: snapshot.participants.map(compactParticipantSummary),
  };
}

export async function removeParticipantOp(
  ctx: EvalLabToolContext,
  scope: EvalLab.CapabilityScope,
  input: EvalLab.EvalLabRemoveParticipantInput,
): Promise<EvalLab.EvalLabParticipantMutationResult> {
  const benchId = requireNonEmpty(input.benchId, 'benchId');
  const participantId = requireNonEmpty(input.participantId, 'participantId');
  const snapshot = await ctx.removeParticipantUseCase.execute({
    orgId: scope.orgId,
    benchId,
    participantId,
  });
  await ctx.recordAudit(scope, 'eval.participant.removed', participantId);
  return {
    benchId,
    status: snapshot.bench.status,
    participants: snapshot.participants.map(compactParticipantSummary),
  };
}

export async function runParticipantOp(
  ctx: EvalLabToolContext,
  scope: EvalLab.CapabilityScope,
  input: EvalLab.EvalLabRunParticipantInput,
): Promise<EvalLab.EvalLabRunParticipantResult> {
  const principal = await ctx.principals.resolve(scope);
  const benchId = requireNonEmpty(input.benchId, 'benchId');
  const participantId = requireNonEmpty(input.participantId, 'participantId');
  const snapshot = await ctx.runParticipantUseCase.execute({
    orgId: scope.orgId,
    benchId,
    participantId,
    principal,
  });
  await ctx.recordAudit(scope, 'eval.participant.run_requested', participantId);
  return {
    benchId,
    participantId,
    status: snapshot.bench.status,
    trialCount: snapshot.experiment?.trialCount ?? 0,
  };
}

export async function retryTrialOp(
  ctx: EvalLabToolContext,
  scope: EvalLab.CapabilityScope,
  input: EvalLab.EvalLabRetryTrialInput,
): Promise<EvalLab.EvalLabRetryTrialResult> {
  const principal = await ctx.principals.resolve(scope);
  const benchId = requireNonEmpty(input.benchId, 'benchId');
  const trialId = requireNonEmpty(input.trialId, 'trialId');
  const snapshot = await ctx.retryTrialUseCase.execute({
    orgId: scope.orgId,
    benchId,
    trialId,
    principal,
  });
  await ctx.recordAudit(scope, 'eval.trial.retried', trialId);
  return { benchId, trialId, status: snapshot.bench.status };
}

export async function cancelParticipantOp(
  ctx: EvalLabToolContext,
  scope: EvalLab.CapabilityScope,
  input: EvalLab.EvalLabRunParticipantInput,
): Promise<EvalLab.EvalLabRunParticipantResult> {
  const benchId = requireNonEmpty(input.benchId, 'benchId');
  const participantId = requireNonEmpty(input.participantId, 'participantId');
  const snapshot = await ctx.cancelParticipantUseCase.execute({
    orgId: scope.orgId,
    benchId,
    participantId,
  });
  await ctx.recordAudit(scope, 'eval.participant.cancelled', participantId);
  return {
    benchId,
    participantId,
    status: snapshot.bench.status,
    trialCount: snapshot.experiment?.trialCount ?? 0,
  };
}
