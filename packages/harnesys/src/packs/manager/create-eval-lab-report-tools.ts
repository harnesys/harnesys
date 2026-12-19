import type { CapabilityScope } from '../../domain/pack.ts';
import type {
  EvalLabCompareVariantsInput,
  EvalLabGetExperimentInput,
  EvalLabGetTrialTraceInput,
  EvalLabGradeTrialInput,
  EvalLabListExperimentsInput,
  EvalLabPromoteVariantInput,
  EvalLabSetVerdictInput,
  EvalLabToolsPort,
  EvalLabWaitExperimentInput,
} from '../../ports/eval-lab-tools.ts';
import { type ToolDefinition, tool } from '../../ports/tools.ts';
import { descriptionOf, requireField } from './create-eval-lab-tool-shared.ts';
import { runToolGuard } from './manager-tool-guard.ts';

export function createEvalLabReportTools(
  evalLab: EvalLabToolsPort,
  resolveScope: () => CapabilityScope,
): ToolDefinition[] {
  const scope = resolveScope;
  return [
    tool('eval_get_experiment', {
      group: 'manager',
      description: descriptionOf('eval_get_experiment'),
      input: {
        type: 'object',
        properties: { benchId: { type: 'string' }, includeTrials: { type: 'boolean' } },
        required: ['benchId'],
      },
      execute: (raw) =>
        runToolGuard(async () => {
          const input = raw as Partial<EvalLabGetExperimentInput>;
          const benchId = requireField(
            input as Record<string, unknown>,
            'benchId',
            'eval_get_experiment',
          );
          if (typeof benchId !== 'string') {
            return benchId;
          }
          return await evalLab.getExperiment(scope(), {
            benchId,
            ...(input.includeTrials === undefined ? {} : { includeTrials: input.includeTrials }),
          });
        }),
    }),
    tool('eval_wait_experiment', {
      group: 'manager',
      description: descriptionOf('eval_wait_experiment'),
      input: {
        type: 'object',
        properties: {
          benchId: { type: 'string' },
          timeoutMs: { type: 'number' },
          includeTrials: { type: 'boolean' },
        },
        required: ['benchId'],
      },
      execute: (raw) =>
        runToolGuard(async () => {
          const input = raw as Partial<EvalLabWaitExperimentInput>;
          const benchId = requireField(
            input as Record<string, unknown>,
            'benchId',
            'eval_wait_experiment',
          );
          if (typeof benchId !== 'string') {
            return benchId;
          }
          return await evalLab.waitExperiment(scope(), {
            benchId,
            ...(input.timeoutMs === undefined ? {} : { timeoutMs: input.timeoutMs }),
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
      execute: (raw) =>
        runToolGuard(async () => {
          const input = raw as Partial<EvalLabCompareVariantsInput>;
          const benchId = requireField(
            input as Record<string, unknown>,
            'benchId',
            'eval_compare_variants',
          );
          if (typeof benchId !== 'string') {
            return benchId;
          }
          return await evalLab.compareVariants(scope(), {
            benchId,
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
      execute: (raw) =>
        runToolGuard(async () => {
          const input = raw as Partial<EvalLabGetTrialTraceInput>;
          const benchId = requireField(
            input as Record<string, unknown>,
            'benchId',
            'eval_get_trial_trace',
          );
          if (typeof benchId !== 'string') {
            return benchId;
          }
          const trialId = requireField(
            input as Record<string, unknown>,
            'trialId',
            'eval_get_trial_trace',
          );
          if (typeof trialId !== 'string') {
            return trialId;
          }
          return await evalLab.getTrialTrace(scope(), {
            benchId,
            trialId,
            ...(input.maxEvents === undefined ? {} : { maxEvents: input.maxEvents }),
          });
        }),
    }),
    tool('eval_grade_trial', {
      group: 'manager',
      description: descriptionOf('eval_grade_trial'),
      input: {
        type: 'object',
        properties: { benchId: { type: 'string' }, trialId: { type: 'string' } },
        required: ['benchId'],
      },
      execute: (raw) =>
        runToolGuard(async () => {
          const input = raw as Partial<EvalLabGradeTrialInput>;
          const benchId = requireField(
            input as Record<string, unknown>,
            'benchId',
            'eval_grade_trial',
          );
          if (typeof benchId !== 'string') {
            return benchId;
          }
          return await evalLab.gradeTrial(scope(), {
            benchId,
            ...(input.trialId === undefined ? {} : { trialId: input.trialId }),
          });
        }),
    }),
    tool('eval_set_verdict', {
      group: 'manager',
      description: descriptionOf('eval_set_verdict'),
      input: {
        type: 'object',
        properties: {
          benchId: { type: 'string' },
          outcome: {
            type: 'string',
            enum: ['pending', 'winner', 'tie', 'inconclusive'],
          },
          winnerParticipantId: { type: 'string' },
          notes: { type: 'string' },
        },
        required: ['benchId', 'outcome'],
      },
      execute: (raw) =>
        runToolGuard(async () => {
          const input = raw as Partial<EvalLabSetVerdictInput>;
          const benchId = requireField(
            input as Record<string, unknown>,
            'benchId',
            'eval_set_verdict',
          );
          if (typeof benchId !== 'string') {
            return benchId;
          }
          if (typeof input.outcome !== 'string') {
            return { error: 'benchId and outcome are required for eval_set_verdict' };
          }
          return await evalLab.setVerdict(scope(), {
            benchId,
            outcome: input.outcome,
            ...(input.winnerParticipantId === undefined
              ? {}
              : { winnerParticipantId: input.winnerParticipantId }),
            ...(input.notes === undefined ? {} : { notes: input.notes }),
          });
        }),
    }),
    tool('eval_list_experiments', {
      group: 'manager',
      description: descriptionOf('eval_list_experiments'),
      input: {
        type: 'object',
        properties: {
          limit: { type: 'number' },
          includeArchived: { type: 'boolean' },
        },
      },
      execute: (raw) =>
        runToolGuard(() => {
          const input = raw as EvalLabListExperimentsInput;
          return evalLab.listExperiments(scope(), {
            ...(input.limit === undefined ? {} : { limit: input.limit }),
            ...(input.includeArchived === undefined
              ? {}
              : { includeArchived: input.includeArchived }),
          });
        }),
    }),
    tool('eval_promote_variant', {
      group: 'manager',
      description: descriptionOf('eval_promote_variant'),
      input: {
        type: 'object',
        properties: {
          variantId: { type: 'string' },
          target: {
            type: 'object',
            properties: {
              kind: { type: 'string', enum: ['existing', 'new'] },
              agentId: { type: 'string' },
              name: { type: 'string' },
              role: { type: 'string' },
              level: { type: 'string', enum: ['top', 'delegate'] },
              departmentId: { type: ['string', 'null'] },
            },
            required: ['kind'],
          },
          confirm: { type: 'boolean' },
        },
        required: ['variantId', 'target', 'confirm'],
      },
      gate: () => ({ decision: 'ask' as const }),
      execute: (raw) =>
        runToolGuard(async () => {
          const input = raw as Partial<EvalLabPromoteVariantInput>;
          const variantId = requireField(
            input as Record<string, unknown>,
            'variantId',
            'eval_promote_variant',
          );
          if (typeof variantId !== 'string') {
            return variantId;
          }
          if (input.target === undefined) {
            return { error: 'variantId and target are required for eval_promote_variant' };
          }
          if (input.confirm !== true) {
            return { error: 'confirm must be true for eval_promote_variant' };
          }
          return await evalLab.promoteVariant(scope(), {
            variantId,
            target: input.target,
            confirm: true,
          });
        }),
    }),
  ];
}
