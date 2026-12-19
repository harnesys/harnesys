import type { CapabilityScope } from '../../domain/pack.ts';
import type {
  EvalLabAddParticipantInput,
  EvalLabCreateExperimentInput,
  EvalLabRemoveParticipantInput,
  EvalLabToolsPort,
  EvalLabUpdateParticipantInput,
} from '../../ports/eval-lab-tools.ts';
import { type ToolDefinition, tool } from '../../ports/tools.ts';
import {
  descriptionOf,
  experimentRequestOf,
  PARTICIPANT_TARGET_SCHEMA,
  requireField,
  requireTwoFields,
} from './create-eval-lab-tool-shared.ts';
import { runToolGuard } from './manager-tool-guard.ts';

export function createEvalLabExperimentSetupTools(
  evalLab: EvalLabToolsPort,
  resolveScope: () => CapabilityScope,
): ToolDefinition[] {
  const scope = resolveScope;
  return [
    tool('eval_create_experiment', {
      group: 'manager',
      description: descriptionOf('eval_create_experiment'),
      input: {
        type: 'object',
        properties: {
          title: { type: 'string' },
          suite: { type: 'object' },
          variants: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                label: { type: 'string' },
                variantId: { type: 'string' },
                sourceAgentId: { type: 'string' },
                patch: { type: 'object' },
              },
            },
          },
          participants: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                label: { type: 'string' },
                target: PARTICIPANT_TARGET_SCHEMA,
              },
              required: ['target'],
            },
          },
          repeatCount: { type: 'number' },
          options: { type: 'object' },
          budget: { type: 'object' },
          iterationOfBenchId: { type: 'string' },
          start: { type: 'boolean' },
        },
        required: ['title', 'suite'],
      },
      execute: (raw) =>
        runToolGuard(async () => {
          const request = experimentRequestOf(raw as Partial<EvalLabCreateExperimentInput>);
          if (request === null) {
            return {
              error:
                'title, suite and at least one variant or participant are required for eval_create_experiment',
            };
          }
          return await evalLab.createExperiment(scope(), request);
        }),
    }),
    tool('eval_add_participant', {
      group: 'manager',
      description: descriptionOf('eval_add_participant'),
      input: {
        type: 'object',
        properties: {
          benchId: { type: 'string' },
          target: PARTICIPANT_TARGET_SCHEMA,
          label: { type: 'string' },
        },
        required: ['benchId', 'target'],
      },
      execute: (raw) =>
        runToolGuard(async () => {
          const input = raw as Partial<EvalLabAddParticipantInput>;
          const benchId = requireField(
            input as Record<string, unknown>,
            'benchId',
            'eval_add_participant',
          );
          if (typeof benchId !== 'string') {
            return benchId;
          }
          if (input.target === undefined) {
            return { error: 'benchId and target are required for eval_add_participant' };
          }
          return await evalLab.addParticipant(scope(), {
            benchId,
            target: input.target,
            ...(input.label === undefined ? {} : { label: input.label }),
          });
        }),
    }),
    tool('eval_update_participant', {
      group: 'manager',
      description: descriptionOf('eval_update_participant'),
      input: {
        type: 'object',
        properties: {
          benchId: { type: 'string' },
          participantId: { type: 'string' },
          target: PARTICIPANT_TARGET_SCHEMA,
          label: { type: 'string' },
        },
        required: ['benchId', 'participantId', 'target'],
      },
      execute: (raw) =>
        runToolGuard(async () => {
          const input = raw as Partial<EvalLabUpdateParticipantInput>;
          const ids = requireTwoFields(
            input as Record<string, unknown>,
            'benchId',
            'participantId',
            'eval_update_participant',
          );
          if ('error' in ids) {
            return ids;
          }
          if (input.target === undefined) {
            return {
              error: 'benchId, participantId and target are required for eval_update_participant',
            };
          }
          return await evalLab.updateParticipant(scope(), {
            benchId: ids.first,
            participantId: ids.second,
            target: input.target,
            ...(input.label === undefined ? {} : { label: input.label }),
          });
        }),
    }),
    tool('eval_remove_participant', {
      group: 'manager',
      description: descriptionOf('eval_remove_participant'),
      input: {
        type: 'object',
        properties: {
          benchId: { type: 'string' },
          participantId: { type: 'string' },
        },
        required: ['benchId', 'participantId'],
      },
      execute: (raw) =>
        runToolGuard(async () => {
          const input = raw as Partial<EvalLabRemoveParticipantInput>;
          const ids = requireTwoFields(
            input as Record<string, unknown>,
            'benchId',
            'participantId',
            'eval_remove_participant',
          );
          if ('error' in ids) {
            return ids;
          }
          return await evalLab.removeParticipant(scope(), {
            benchId: ids.first,
            participantId: ids.second,
          });
        }),
    }),
  ];
}
