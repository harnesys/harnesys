import type { CapabilityScope } from '../../domain/pack.ts';
import type {
  EvalLabCancelExperimentInput,
  EvalLabCompareVariantsInput,
  EvalLabCreateExperimentInput,
  EvalLabCreateVariantInput,
  EvalLabGetExperimentInput,
  EvalLabGetTrialTraceInput,
  EvalLabListExperimentsInput,
  EvalLabListPresetsInput,
  EvalLabListVariantsInput,
  EvalLabStartExperimentInput,
  EvalLabToolExperimentVariantInput,
  EvalLabToolSuiteSource,
  EvalLabToolsPort,
  EvalLabToolVariantSource,
} from '../../ports/eval-lab-tools.ts';
import { type ToolDefinition, tool } from '../../ports/tools.ts';
import { EVAL_LAB_TOOL_DESCRIPTIONS } from './eval-lab-tool-descriptions.ts';
import { runToolGuard } from './manager-tool-guard.ts';

const DESCRIPTION_BY_NAME = new Map<string, string>(
  EVAL_LAB_TOOL_DESCRIPTIONS.map((entry) => [entry.name, entry.description] as const),
);

function descriptionOf(name: string): string {
  return DESCRIPTION_BY_NAME.get(name) ?? name;
}

function experimentRequestOf(
  input: Partial<EvalLabCreateExperimentInput>,
): EvalLabCreateExperimentInput | null {
  if (
    typeof input.title !== 'string' ||
    input.suite === undefined ||
    !Array.isArray(input.variants)
  ) {
    return null;
  }
  const request: EvalLabCreateExperimentInput = {
    title: input.title,
    suite: input.suite as EvalLabToolSuiteSource,
    variants: input.variants as EvalLabToolExperimentVariantInput[],
  };
  if (input.repeatCount !== undefined) {
    request.repeatCount = input.repeatCount;
  }
  if (input.options !== undefined) {
    request.options = input.options;
  }
  if (input.budget !== undefined) {
    request.budget = input.budget;
  }
  if (input.iterationOfBenchId !== undefined) {
    request.iterationOfBenchId = input.iterationOfBenchId;
  }
  if (input.start !== undefined) {
    request.start = input.start;
  }
  return request;
}

export function createEvalLabTools(
  evalLab: EvalLabToolsPort,
  resolveScope: () => CapabilityScope,
): ToolDefinition[] {
  return [
    tool('eval_list_presets', {
      group: 'manager',
      description: descriptionOf('eval_list_presets'),
      input: {
        type: 'object',
        properties: { tag: { type: 'string' } },
      },
      execute: async (raw) =>
        runToolGuard(async () => {
          const input = raw as EvalLabListPresetsInput;
          return await evalLab.listPresets(resolveScope(), {
            ...(input.tag === undefined ? {} : { tag: input.tag }),
          });
        }),
    }),
    tool('eval_list_variants', {
      group: 'manager',
      description: descriptionOf('eval_list_variants'),
      input: {
        type: 'object',
        properties: { agentId: { type: 'string' } },
      },
      execute: async (raw) =>
        runToolGuard(async () => {
          const input = raw as EvalLabListVariantsInput;
          return await evalLab.listVariants(resolveScope(), {
            ...(input.agentId === undefined ? {} : { agentId: input.agentId }),
          });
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
      execute: async (raw) =>
        runToolGuard(async () => {
          const input = raw as Partial<EvalLabCreateVariantInput>;
          if (typeof input.name !== 'string' || input.source === undefined) {
            return { error: 'name and source are required for eval_create_variant' };
          }
          const source = input.source as EvalLabToolVariantSource;
          return await evalLab.createVariant(resolveScope(), {
            name: input.name,
            source,
            ...(input.patch === undefined ? {} : { patch: input.patch }),
          });
        }),
    }),
    tool('eval_create_experiment', {
      group: 'manager',
      description: descriptionOf('eval_create_experiment'),
      input: {
        type: 'object',
        properties: {
          title: { type: 'string' },
          suite: { type: 'object' },
          variants: { type: 'array', items: { type: 'object' } },
          repeatCount: { type: 'number' },
          options: { type: 'object' },
          budget: { type: 'object' },
          iterationOfBenchId: { type: 'string' },
          start: { type: 'boolean' },
        },
        required: ['title', 'suite', 'variants'],
      },
      execute: async (raw) =>
        runToolGuard(async () => {
          const request = experimentRequestOf(raw as Partial<EvalLabCreateExperimentInput>);
          if (request === null) {
            return { error: 'title, suite and variants are required for eval_create_experiment' };
          }
          return await evalLab.createExperiment(resolveScope(), request);
        }),
    }),
    tool('eval_start_experiment', {
      group: 'manager',
      description: descriptionOf('eval_start_experiment'),
      input: {
        type: 'object',
        properties: { benchId: { type: 'string' } },
        required: ['benchId'],
      },
      execute: async (raw) =>
        runToolGuard(async () => {
          const input = raw as Partial<EvalLabStartExperimentInput>;
          if (typeof input.benchId !== 'string' || input.benchId.length === 0) {
            return { error: 'benchId is required for eval_start_experiment' };
          }
          return await evalLab.startExperiment(resolveScope(), { benchId: input.benchId });
        }),
    }),
    tool('eval_get_experiment', {
      group: 'manager',
      description: descriptionOf('eval_get_experiment'),
      input: {
        type: 'object',
        properties: {
          benchId: { type: 'string' },
          includeTrials: { type: 'boolean' },
        },
        required: ['benchId'],
      },
      execute: async (raw) =>
        runToolGuard(async () => {
          const input = raw as Partial<EvalLabGetExperimentInput>;
          if (typeof input.benchId !== 'string' || input.benchId.length === 0) {
            return { error: 'benchId is required for eval_get_experiment' };
          }
          return await evalLab.getExperiment(resolveScope(), {
            benchId: input.benchId,
            ...(input.includeTrials === undefined ? {} : { includeTrials: input.includeTrials }),
          });
        }),
    }),
    tool('eval_compare_variants', {
      group: 'manager',
      description: descriptionOf('eval_compare_variants'),
      input: {
        type: 'object',
        properties: {
          benchId: { type: 'string' },
          participantIds: { type: 'array', items: { type: 'string' } },
        },
        required: ['benchId'],
      },
      execute: async (raw) =>
        runToolGuard(async () => {
          const input = raw as Partial<EvalLabCompareVariantsInput>;
          if (typeof input.benchId !== 'string' || input.benchId.length === 0) {
            return { error: 'benchId is required for eval_compare_variants' };
          }
          return await evalLab.compareVariants(resolveScope(), {
            benchId: input.benchId,
            ...(input.participantIds === undefined ? {} : { participantIds: input.participantIds }),
          });
        }),
    }),
    tool('eval_get_trial_trace', {
      group: 'manager',
      description: descriptionOf('eval_get_trial_trace'),
      input: {
        type: 'object',
        properties: {
          benchId: { type: 'string' },
          trialId: { type: 'string' },
          maxEvents: { type: 'number' },
        },
        required: ['benchId', 'trialId'],
      },
      execute: async (raw) =>
        runToolGuard(async () => {
          const input = raw as Partial<EvalLabGetTrialTraceInput>;
          if (
            typeof input.benchId !== 'string' ||
            input.benchId.length === 0 ||
            typeof input.trialId !== 'string' ||
            input.trialId.length === 0
          ) {
            return { error: 'benchId and trialId are required for eval_get_trial_trace' };
          }
          return await evalLab.getTrialTrace(resolveScope(), {
            benchId: input.benchId,
            trialId: input.trialId,
            ...(input.maxEvents === undefined ? {} : { maxEvents: input.maxEvents }),
          });
        }),
    }),
    tool('eval_cancel_experiment', {
      group: 'manager',
      description: descriptionOf('eval_cancel_experiment'),
      input: {
        type: 'object',
        properties: { benchId: { type: 'string' } },
        required: ['benchId'],
      },
      execute: async (raw) =>
        runToolGuard(async () => {
          const input = raw as Partial<EvalLabCancelExperimentInput>;
          if (typeof input.benchId !== 'string' || input.benchId.length === 0) {
            return { error: 'benchId is required for eval_cancel_experiment' };
          }
          return await evalLab.cancelExperiment(resolveScope(), { benchId: input.benchId });
        }),
    }),
    tool('eval_list_experiments', {
      group: 'manager',
      description: descriptionOf('eval_list_experiments'),
      input: {
        type: 'object',
        properties: { limit: { type: 'number' } },
      },
      execute: async (raw) =>
        runToolGuard(async () => {
          const input = raw as EvalLabListExperimentsInput;
          return await evalLab.listExperiments(resolveScope(), {
            ...(input.limit === undefined ? {} : { limit: input.limit }),
          });
        }),
    }),
  ];
}
