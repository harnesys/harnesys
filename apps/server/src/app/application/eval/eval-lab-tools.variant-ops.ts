import type * as EvalLab from 'harnesys';
import { EvalLabValidation } from '../../domain/eval/eval-lab.error.ts';
import {
  asToolJsonValue,
  compactVariantSummary,
  EVAL_LAB_TOOL_DEFAULT_VARIANTS,
  EVAL_LAB_TOOL_MAX_VARIANTS,
} from './eval-lab-tools.compact.ts';
import type { EvalLabToolContext } from './eval-lab-tools.service.context.ts';
import { isUuid, positiveIntInRange, requireNonEmpty } from './eval-lab-tools.service.helpers.ts';

export async function listVariantsOp(
  ctx: EvalLabToolContext,
  scope: EvalLab.CapabilityScope,
  input: EvalLab.EvalLabListVariantsInput,
): Promise<EvalLab.EvalLabListVariantsResult> {
  if (
    input.agentId !== undefined &&
    (typeof input.agentId !== 'string' || !isUuid(input.agentId))
  ) {
    throw new EvalLabValidation('agent_id_invalid');
  }
  const limit =
    input.limit === undefined
      ? EVAL_LAB_TOOL_DEFAULT_VARIANTS
      : positiveIntInRange(input.limit, 'limit', 1, EVAL_LAB_TOOL_MAX_VARIANTS);
  const response = await ctx.listVariantsUseCase.execute({
    orgId: scope.orgId,
    ...(input.agentId === undefined ? {} : { sourceAgentId: input.agentId }),
  });
  return { variants: response.items.slice(0, limit).map(compactVariantSummary) };
}

export async function getVariantOp(
  ctx: EvalLabToolContext,
  scope: EvalLab.CapabilityScope,
  input: EvalLab.EvalLabGetVariantInput,
): Promise<EvalLab.EvalLabGetVariantResult> {
  const variantId = requireNonEmpty(input.variantId, 'variantId');
  const variant = await ctx.getVariantUseCase.execute({ orgId: scope.orgId, variantId });
  return {
    variantId: variant.id,
    name: variant.name,
    hash: variant.hash,
    sourceKind: variant.sourceKind,
    sourceAgentId: variant.sourceAgentId,
    baseVariantId: variant.baseVariantId,
    patch: asToolJsonValue(variant.patch),
    snapshot: asToolJsonValue(variant.snapshot),
    createdAt: variant.createdAt,
  };
}

export async function diffVariantOp(
  ctx: EvalLabToolContext,
  scope: EvalLab.CapabilityScope,
  input: EvalLab.EvalLabDiffVariantInput,
): Promise<EvalLab.EvalLabDiffVariantResult> {
  const variantId = requireNonEmpty(input.variantId, 'variantId');
  const diff = await ctx.diffVariantUseCase.execute({ orgId: scope.orgId, variantId });
  return {
    variantId: diff.variantId,
    base: diff.base,
    changes: diff.changes.map((change) => ({
      field: change.field,
      kind: change.kind,
      ...(change.before === undefined ? {} : { before: asToolJsonValue(change.before) }),
      ...(change.after === undefined ? {} : { after: asToolJsonValue(change.after) }),
    })),
  };
}

export async function createVariantOp(
  ctx: EvalLabToolContext,
  scope: EvalLab.CapabilityScope,
  input: EvalLab.EvalLabCreateVariantInput,
): Promise<EvalLab.EvalLabCreateVariantResult> {
  const principal = await ctx.principals.resolve(scope);
  const name = requireNonEmpty(input.name, 'name');
  const variant = await ctx.createVariantUseCase.execute({
    orgId: scope.orgId,
    principal,
    name,
    source: input.source,
    ...(input.patch === undefined ? {} : { patch: input.patch }),
  });
  await ctx.recordAudit(scope, 'eval.variant.created', variant.id);
  return { variantId: variant.id, hash: variant.hash, name: variant.name };
}

export async function promoteVariantOp(
  ctx: EvalLabToolContext,
  scope: EvalLab.CapabilityScope,
  input: EvalLab.EvalLabPromoteVariantInput,
): Promise<EvalLab.EvalLabPromoteVariantResult> {
  const principal = await ctx.principals.resolve(scope);
  const variantId = requireNonEmpty(input.variantId, 'variantId');
  if (input.confirm !== true) {
    throw new EvalLabValidation('promotion_confirm_required');
  }
  const promoted = await ctx.promoteVariantUseCase.execute({
    orgId: scope.orgId,
    variantId,
    principal,
    target: input.target,
    confirm: true,
  });
  await ctx.recordAudit(scope, 'eval.variant.promoted', variantId);
  return promoted;
}
