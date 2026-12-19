import type * as EvalLab from 'harnesys';
import { EvalLabValidation } from '../../domain/eval/eval-lab.error.ts';
import {
  EVAL_LAB_TOOL_DEFAULT_RUNNER_MODELS,
  EVAL_LAB_TOOL_MAX_RUNNER_MODELS,
} from './eval-lab-tools.compact.ts';
import type { EvalLabToolContext } from './eval-lab-tools.service.context.ts';
import { positiveIntInRange, requireNonEmpty } from './eval-lab-tools.service.helpers.ts';

export async function listRunnersOp(
  ctx: EvalLabToolContext,
  scope: EvalLab.CapabilityScope,
): Promise<EvalLab.EvalLabListRunnersResult> {
  const response = await ctx.listRunnersUseCase.execute({ orgId: scope.orgId });
  return {
    runners: response.runners.map((runner) => ({
      id: runner.id,
      label: runner.label,
      available: runner.available,
      ...(runner.unavailableReason === undefined
        ? {}
        : { unavailableReason: runner.unavailableReason }),
      ...(runner.minimumVersion === undefined ? {} : { minimumVersion: runner.minimumVersion }),
      ...(runner.installedVersion === undefined
        ? {}
        : { installedVersion: runner.installedVersion }),
    })),
  };
}

export async function listRunnerModelsOp(
  ctx: EvalLabToolContext,
  scope: EvalLab.CapabilityScope,
  input: EvalLab.EvalLabListRunnerModelsInput,
): Promise<EvalLab.EvalLabListRunnerModelsResult> {
  const runnerId = requireNonEmpty(input.runnerId, 'runnerId').trim();
  const limit =
    input.limit === undefined
      ? EVAL_LAB_TOOL_DEFAULT_RUNNER_MODELS
      : positiveIntInRange(input.limit, 'limit', 1, EVAL_LAB_TOOL_MAX_RUNNER_MODELS);
  if (input.query !== undefined && typeof input.query !== 'string') {
    throw new EvalLabValidation('query_invalid');
  }
  const query = (input.query ?? '').trim().slice(0, 200).toLowerCase();
  const response = await ctx.listRunnerModelsUseCase.execute({ orgId: scope.orgId, runnerId });
  const matching = response.models.filter((model) => {
    if (query.length === 0) {
      return true;
    }
    return [model.id, model.label, model.provider, model.model, model.providerLabel]
      .filter((value): value is string => typeof value === 'string')
      .some((value) => value.toLowerCase().includes(query));
  });
  return {
    runnerId: response.runnerId,
    supported: response.supported,
    models: matching.slice(0, limit).map((model) => ({
      id: model.id,
      label: model.label,
      ...(model.provider === undefined ? {} : { provider: model.provider }),
      ...(model.providerLabel === undefined ? {} : { providerLabel: model.providerLabel }),
      ...(model.model === undefined ? {} : { model: model.model }),
      ...(model.variants === undefined ? {} : { variants: model.variants }),
      ...(model.efforts === undefined ? {} : { efforts: model.efforts }),
      ...(model.default === undefined ? {} : { default: model.default }),
    })),
    total: matching.length,
    truncated: matching.length > limit,
    ...(response.reason === undefined ? {} : { reason: response.reason }),
  };
}
