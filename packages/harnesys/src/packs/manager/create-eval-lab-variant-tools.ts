import type { CapabilityScope } from '../../domain/pack.ts';
import type {
  EvalLabCreateVariantInput,
  EvalLabDiffVariantInput,
  EvalLabGetVariantInput,
  EvalLabListVariantsInput,
  EvalLabToolsPort,
  EvalLabToolVariantSource,
} from '../../ports/eval-lab-tools.ts';
import { type ToolDefinition, tool } from '../../ports/tools.ts';
import { descriptionOf, requireField } from './create-eval-lab-tool-shared.ts';
import { runToolGuard } from './manager-tool-guard.ts';

export function createEvalLabVariantTools(
  evalLab: EvalLabToolsPort,
  resolveScope: () => CapabilityScope,
): ToolDefinition[] {
  const scope = resolveScope;
  return [
    tool('eval_list_variants', {
      group: 'manager',
      description: descriptionOf('eval_list_variants'),
      input: {
        type: 'object',
        properties: { agentId: { type: 'string' }, limit: { type: 'number' } },
      },
      execute: (raw) =>
        runToolGuard(() => {
          const input = raw as EvalLabListVariantsInput;
          return evalLab.listVariants(scope(), {
            ...(input.agentId === undefined ? {} : { agentId: input.agentId }),
            ...(input.limit === undefined ? {} : { limit: input.limit }),
          });
        }),
    }),
    tool('eval_get_variant', {
      group: 'manager',
      description: descriptionOf('eval_get_variant'),
      input: {
        type: 'object',
        properties: { variantId: { type: 'string' } },
        required: ['variantId'],
      },
      execute: (raw) =>
        runToolGuard(async () => {
          const input = raw as Partial<EvalLabGetVariantInput>;
          const variantId = requireField(
            input as Record<string, unknown>,
            'variantId',
            'eval_get_variant',
          );
          if (typeof variantId !== 'string') {
            return variantId;
          }
          return await evalLab.getVariant(scope(), { variantId });
        }),
    }),
    tool('eval_diff_variant', {
      group: 'manager',
      description: descriptionOf('eval_diff_variant'),
      input: {
        type: 'object',
        properties: { variantId: { type: 'string' } },
        required: ['variantId'],
      },
      execute: (raw) =>
        runToolGuard(async () => {
          const input = raw as Partial<EvalLabDiffVariantInput>;
          const variantId = requireField(
            input as Record<string, unknown>,
            'variantId',
            'eval_diff_variant',
          );
          if (typeof variantId !== 'string') {
            return variantId;
          }
          return await evalLab.diffVariant(scope(), { variantId });
        }),
    }),
    tool('eval_create_variant', {
      group: 'manager',
      description: descriptionOf('eval_create_variant'),
      input: {
        type: 'object',
        properties: {
          name: { type: 'string' },
          source: {
            type: 'object',
            properties: {
              kind: { type: 'string', enum: ['agent', 'variant', 'base'] },
              agentId: { type: 'string' },
              variantId: { type: 'string' },
            },
            required: ['kind'],
          },
          patch: { type: 'object' },
        },
        required: ['name', 'source'],
      },
      execute: (raw) =>
        runToolGuard(async () => {
          const input = raw as Partial<EvalLabCreateVariantInput>;
          const name = requireField(
            input as Record<string, unknown>,
            'name',
            'eval_create_variant',
          );
          if (typeof name !== 'string') {
            return name;
          }
          if (input.source === undefined) {
            return { error: 'name and source are required for eval_create_variant' };
          }
          return await evalLab.createVariant(scope(), {
            name,
            source: input.source as EvalLabToolVariantSource,
            ...(input.patch === undefined ? {} : { patch: input.patch }),
          });
        }),
    }),
  ];
}
