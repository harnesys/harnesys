import type { CapabilityScope } from '../../domain/pack.ts';
import type {
  EvalLabCompareVariantsInput,
  EvalLabCreateVariantInput,
  EvalLabDiffVariantInput,
  EvalLabGetVariantInput,
  EvalLabListVariantsInput,
  EvalLabPromoteVariantInput,
  EvalLabPromoteVariantTarget,
  EvalLabToolsPort,
  EvalLabToolVariantSource,
} from '../../ports/eval-lab-tools.ts';
import { type ToolDefinition, tool } from '../../ports/tools.ts';
import {
  descriptionOf,
  EVAL_TARGET_KINDS,
  EVAL_TARGET_SCHEMA,
  evalActionSideEffect,
  hasAction,
  invalidActionError,
  invalidTargetKindError,
  requireField,
  VARIANT_SOURCE_SCHEMA,
} from './create-eval-lab-tool-shared.ts';
import { runToolGuard } from './manager-tool-guard.ts';

export const EVAL_VARIANT_ACTIONS = [
  'list',
  'get',
  'diff',
  'create',
  'promote',
  'compare',
] as const;
export const EVAL_VARIANT_READ_ACTIONS = ['list', 'get', 'diff', 'compare'] as const;
export type EvalVariantAction = (typeof EVAL_VARIANT_ACTIONS)[number];

interface EvalVariantToolInput {
  action?: unknown;
  agentId?: string;
  limit?: number;
  variantId?: string;
  name?: string;
  source?: unknown;
  patch?: unknown;
  target?: unknown;
  confirm?: boolean;
  benchId?: string;
  participantIds?: string[];
}

async function executeVariantList(
  evalLab: EvalLabToolsPort,
  scope: CapabilityScope,
  input: EvalVariantToolInput,
): Promise<unknown> {
  const listInput = input as EvalLabListVariantsInput;
  return await evalLab.listVariants(scope, {
    ...(listInput.agentId === undefined ? {} : { agentId: listInput.agentId }),
    ...(listInput.limit === undefined ? {} : { limit: listInput.limit }),
  });
}

async function executeVariantGet(
  evalLab: EvalLabToolsPort,
  scope: CapabilityScope,
  input: EvalVariantToolInput,
  action: 'get' | 'diff',
): Promise<unknown> {
  const variantId = requireField(
    input as Record<string, unknown>,
    'variantId',
    `eval_variant action "${action}"`,
  );
  if (typeof variantId !== 'string') {
    return variantId;
  }
  if (action === 'get') {
    return await evalLab.getVariant(scope, { variantId } satisfies EvalLabGetVariantInput);
  }
  return await evalLab.diffVariant(scope, { variantId } satisfies EvalLabDiffVariantInput);
}

async function executeVariantCreate(
  evalLab: EvalLabToolsPort,
  scope: CapabilityScope,
  input: EvalVariantToolInput,
): Promise<unknown> {
  const name = requireField(
    input as Record<string, unknown>,
    'name',
    'eval_variant action "create"',
  );
  if (typeof name !== 'string') {
    return name;
  }
  const createInput = input as Partial<EvalLabCreateVariantInput>;
  if (createInput.source === undefined) {
    return {
      error: 'name and source are required for eval_variant action "create"',
    };
  }
  return await evalLab.createVariant(scope, {
    name,
    source: createInput.source as EvalLabToolVariantSource,
    ...(createInput.patch === undefined ? {} : { patch: createInput.patch }),
  });
}

async function executeVariantPromote(
  evalLab: EvalLabToolsPort,
  scope: CapabilityScope,
  input: EvalVariantToolInput,
): Promise<unknown> {
  const variantId = requireField(
    input as Record<string, unknown>,
    'variantId',
    'eval_variant action "promote"',
  );
  if (typeof variantId !== 'string') {
    return variantId;
  }
  if (input.target === undefined) {
    return {
      error: 'variantId and target are required for eval_variant action "promote"',
    };
  }
  const kindError = invalidTargetKindError(
    'eval_variant action "promote"',
    input.target,
    EVAL_TARGET_KINDS.promote,
  );
  if (kindError !== null) {
    return kindError;
  }
  if (input.confirm !== true) {
    return { error: 'confirm must be true for eval_variant action "promote"' };
  }
  const promoteInput = input as Partial<EvalLabPromoteVariantInput>;
  return await evalLab.promoteVariant(scope, {
    variantId,
    target: promoteInput.target as EvalLabPromoteVariantTarget,
    confirm: true,
  });
}

async function executeVariantCompare(
  evalLab: EvalLabToolsPort,
  scope: CapabilityScope,
  input: EvalVariantToolInput,
): Promise<unknown> {
  const benchId = requireField(
    input as Record<string, unknown>,
    'benchId',
    'eval_variant action "compare"',
  );
  if (typeof benchId !== 'string') {
    return benchId;
  }
  const compareInput = input as Partial<EvalLabCompareVariantsInput>;
  return await evalLab.compareVariants(scope, {
    benchId,
    ...(compareInput.participantIds === undefined
      ? {}
      : { participantIds: compareInput.participantIds }),
  });
}

async function executeVariant(
  evalLab: EvalLabToolsPort,
  scope: CapabilityScope,
  raw: unknown,
): Promise<unknown> {
  const input = (raw ?? {}) as EvalVariantToolInput;
  const action = input.action;
  if (!hasAction(EVAL_VARIANT_ACTIONS, action)) {
    throw new Error(
      invalidActionError(
        EVAL_VARIANT_ACTIONS,
        action,
        'Use "list"/"get"/"diff"/"compare" to read variants and comparisons, "create" to create a variant, or "promote" with confirm:true after owner approval.',
      ),
    );
  }
  if (action === 'list') {
    return await executeVariantList(evalLab, scope, input);
  }
  if (action === 'get' || action === 'diff') {
    return await executeVariantGet(evalLab, scope, input, action);
  }
  if (action === 'create') {
    return await executeVariantCreate(evalLab, scope, input);
  }
  if (action === 'promote') {
    return await executeVariantPromote(evalLab, scope, input);
  }
  return await executeVariantCompare(evalLab, scope, input);
}

export function createEvalLabVariantTools(
  evalLab: EvalLabToolsPort,
  resolveScope: () => CapabilityScope,
): ToolDefinition[] {
  const scope = resolveScope;
  return [
    tool('eval_variant', {
      ...evalActionSideEffect(EVAL_VARIANT_READ_ACTIONS),
      group: 'manager',
      description: descriptionOf('eval_variant'),
      input: {
        type: 'object',
        properties: {
          action: {
            type: 'string',
            enum: [...EVAL_VARIANT_ACTIONS],
            description:
              'list = list variants (read, optional agentId/limit); get = read one variant by variantId (read); diff = diff variant against source (read); create = create immutable variant from name/source/patch (write); promote = apply variant to an agent or create a new agent (write, approval-gated, needs variantId/target/confirm); compare = compare experiment participants by benchId/participantIds (read).',
          },
          agentId: { type: 'string', description: 'list: filter by source agent id.' },
          limit: { type: 'number', description: 'list: maximum variants (default 20, max 50).' },
          variantId: {
            type: 'string',
            description: 'get/diff/promote: variant id from eval_variant action "list".',
          },
          name: { type: 'string', description: 'create: variant name.' },
          source: VARIANT_SOURCE_SCHEMA,
          patch: { type: 'object', description: 'create: whitelisted variant changes.' },
          target: EVAL_TARGET_SCHEMA,
          confirm: {
            type: 'boolean',
            description: 'promote: must be true; promotion is approval-gated.',
          },
          benchId: {
            type: 'string',
            description: 'compare: experiment id from eval_experiment action "list".',
          },
          participantIds: {
            type: 'array',
            items: { type: 'string' },
            description: 'compare: optional participant ids to compare.',
          },
        },
        required: ['action'],
      },
      gate: (input) =>
        (input as { action?: unknown } | undefined)?.action === 'promote'
          ? { decision: 'ask' as const }
          : undefined,
      execute: (raw) => runToolGuard(async () => await executeVariant(evalLab, scope(), raw)),
    }),
  ];
}
