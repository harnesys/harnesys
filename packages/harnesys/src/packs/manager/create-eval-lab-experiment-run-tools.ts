import type { CapabilityScope } from '../../domain/pack.ts';
import type {
  EvalLabCancelExperimentInput,
  EvalLabRerunExperimentInput,
  EvalLabRetryTrialInput,
  EvalLabStartExperimentInput,
  EvalLabToolsPort,
} from '../../ports/eval-lab-tools.ts';
import { type ToolDefinition, tool } from '../../ports/tools.ts';
import { descriptionOf, requireField, requireTwoFields } from './create-eval-lab-tool-shared.ts';
import { runToolGuard } from './manager-tool-guard.ts';

export function createEvalLabExperimentRunTools(
  evalLab: EvalLabToolsPort,
  resolveScope: () => CapabilityScope,
): ToolDefinition[] {
  const scope = resolveScope;
  return [
    tool('eval_start_experiment', {
      group: 'manager',
      description: descriptionOf('eval_start_experiment'),
      input: {
        type: 'object',
        properties: { benchId: { type: 'string' } },
        required: ['benchId'],
      },
      execute: (raw) =>
        runToolGuard(async () => {
          const input = raw as Partial<EvalLabStartExperimentInput>;
          const benchId = requireField(
            input as Record<string, unknown>,
            'benchId',
            'eval_start_experiment',
          );
          return typeof benchId === 'string'
            ? await evalLab.startExperiment(scope(), { benchId })
            : benchId;
        }),
    }),
    tool('eval_rerun_experiment', {
      group: 'manager',
      description: descriptionOf('eval_rerun_experiment'),
      input: {
        type: 'object',
        properties: { benchId: { type: 'string' } },
        required: ['benchId'],
      },
      execute: (raw) =>
        runToolGuard(async () => {
          const input = raw as Partial<EvalLabRerunExperimentInput>;
          const benchId = requireField(
            input as Record<string, unknown>,
            'benchId',
            'eval_rerun_experiment',
          );
          return typeof benchId === 'string'
            ? await evalLab.rerunExperiment(scope(), { benchId })
            : benchId;
        }),
    }),
    tool('eval_run_participant', {
      group: 'manager',
      description: descriptionOf('eval_run_participant'),
      input: {
        type: 'object',
        properties: { benchId: { type: 'string' }, participantId: { type: 'string' } },
        required: ['benchId', 'participantId'],
      },
      execute: (raw) =>
        runToolGuard(async () => {
          const ids = requireTwoFields(
            raw as Record<string, unknown>,
            'benchId',
            'participantId',
            'eval_run_participant',
          );
          return 'error' in ids
            ? ids
            : await evalLab.runParticipant(scope(), {
                benchId: ids.first,
                participantId: ids.second,
              });
        }),
    }),
    tool('eval_retry_trial', {
      group: 'manager',
      description: descriptionOf('eval_retry_trial'),
      input: {
        type: 'object',
        properties: { benchId: { type: 'string' }, trialId: { type: 'string' } },
        required: ['benchId', 'trialId'],
      },
      execute: (raw) =>
        runToolGuard(async () => {
          const input = raw as Partial<EvalLabRetryTrialInput>;
          const ids = requireTwoFields(
            input as Record<string, unknown>,
            'benchId',
            'trialId',
            'eval_retry_trial',
          );
          return 'error' in ids
            ? ids
            : await evalLab.retryTrial(scope(), {
                benchId: ids.first,
                trialId: ids.second,
              });
        }),
    }),
    tool('eval_cancel_participant', {
      group: 'manager',
      description: descriptionOf('eval_cancel_participant'),
      input: {
        type: 'object',
        properties: { benchId: { type: 'string' }, participantId: { type: 'string' } },
        required: ['benchId', 'participantId'],
      },
      execute: (raw) =>
        runToolGuard(async () => {
          const ids = requireTwoFields(
            raw as Record<string, unknown>,
            'benchId',
            'participantId',
            'eval_cancel_participant',
          );
          return 'error' in ids
            ? ids
            : await evalLab.cancelParticipant(scope(), {
                benchId: ids.first,
                participantId: ids.second,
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
      execute: (raw) =>
        runToolGuard(async () => {
          const input = raw as Partial<EvalLabCancelExperimentInput>;
          const benchId = requireField(
            input as Record<string, unknown>,
            'benchId',
            'eval_cancel_experiment',
          );
          return typeof benchId === 'string'
            ? await evalLab.cancelExperiment(scope(), { benchId })
            : benchId;
        }),
    }),
  ];
}
