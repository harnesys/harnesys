import type { CapabilityScope } from '../../domain/pack.ts';
import type {
  EvalLabAddParticipantInput,
  EvalLabToolParticipantTarget,
  EvalLabToolsPort,
  EvalLabUpdateParticipantInput,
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
  requireTwoFields,
} from './create-eval-lab-tool-shared.ts';
import { runToolGuard } from './manager-tool-guard.ts';

export const EVAL_PARTICIPANT_ACTIONS = ['add', 'update', 'remove'] as const;
export const EVAL_PARTICIPANT_READ_ACTIONS = [] as const;
export type EvalParticipantAction = (typeof EVAL_PARTICIPANT_ACTIONS)[number];

interface EvalParticipantToolInput {
  action?: unknown;
  benchId?: string;
  participantId?: string;
  target?: unknown;
  label?: string;
}

async function executeParticipantAdd(
  evalLab: EvalLabToolsPort,
  scope: CapabilityScope,
  input: EvalParticipantToolInput,
): Promise<unknown> {
  const benchId = requireField(
    input as Record<string, unknown>,
    'benchId',
    'eval_participant action "add"',
  );
  if (typeof benchId !== 'string') {
    return benchId;
  }
  if (input.target === undefined) {
    return {
      error: 'benchId and target are required for eval_participant action "add"',
    };
  }
  const kindError = invalidTargetKindError(
    'eval_participant action "add"',
    input.target,
    EVAL_TARGET_KINDS.participant,
  );
  if (kindError !== null) {
    return kindError;
  }
  const addInput = input as Partial<EvalLabAddParticipantInput>;
  return await evalLab.addParticipant(scope, {
    benchId,
    target: addInput.target as EvalLabToolParticipantTarget,
    ...(addInput.label === undefined ? {} : { label: addInput.label }),
  });
}

async function executeParticipantUpdate(
  evalLab: EvalLabToolsPort,
  scope: CapabilityScope,
  input: EvalParticipantToolInput,
): Promise<unknown> {
  const ids = requireTwoFields(
    input as Record<string, unknown>,
    'benchId',
    'participantId',
    'eval_participant action "update"',
  );
  if ('error' in ids) {
    return ids;
  }
  if (input.target === undefined) {
    return {
      error: 'benchId, participantId and target are required for eval_participant action "update"',
    };
  }
  const kindError = invalidTargetKindError(
    'eval_participant action "update"',
    input.target,
    EVAL_TARGET_KINDS.participant,
  );
  if (kindError !== null) {
    return kindError;
  }
  const updateInput = input as Partial<EvalLabUpdateParticipantInput>;
  return await evalLab.updateParticipant(scope, {
    benchId: ids.first,
    participantId: ids.second,
    target: updateInput.target as EvalLabToolParticipantTarget,
    ...(updateInput.label === undefined ? {} : { label: updateInput.label }),
  });
}

async function executeParticipantRemove(
  evalLab: EvalLabToolsPort,
  scope: CapabilityScope,
  input: EvalParticipantToolInput,
): Promise<unknown> {
  const ids = requireTwoFields(
    input as Record<string, unknown>,
    'benchId',
    'participantId',
    'eval_participant action "remove"',
  );
  if ('error' in ids) {
    return ids;
  }
  return await evalLab.removeParticipant(scope, {
    benchId: ids.first,
    participantId: ids.second,
  });
}

async function executeParticipant(
  evalLab: EvalLabToolsPort,
  scope: CapabilityScope,
  raw: unknown,
): Promise<unknown> {
  const input = (raw ?? {}) as EvalParticipantToolInput;
  const action = input.action;
  if (!hasAction(EVAL_PARTICIPANT_ACTIONS, action)) {
    throw new Error(
      invalidActionError(
        EVAL_PARTICIPANT_ACTIONS,
        action,
        'Use action "add" with benchId and target, "update" with benchId/participantId/target, or "remove" with benchId and participantId.',
      ),
    );
  }
  if (action === 'add') {
    return await executeParticipantAdd(evalLab, scope, input);
  }
  if (action === 'update') {
    return await executeParticipantUpdate(evalLab, scope, input);
  }
  return await executeParticipantRemove(evalLab, scope, input);
}

export function createEvalLabExperimentSetupTools(
  evalLab: EvalLabToolsPort,
  resolveScope: () => CapabilityScope,
): ToolDefinition[] {
  const scope = resolveScope;
  return [
    tool('eval_participant', {
      ...evalActionSideEffect(EVAL_PARTICIPANT_READ_ACTIONS),
      group: 'manager',
      description: descriptionOf('eval_participant'),
      input: {
        type: 'object',
        properties: {
          action: {
            type: 'string',
            enum: [...EVAL_PARTICIPANT_ACTIONS],
            description:
              'add = add a column to a draft experiment (needs benchId and target); update = change a column before runs exist (needs benchId, participantId and target); remove = drop a column with no runs (needs benchId and participantId).',
          },
          benchId: {
            type: 'string',
            description: 'Experiment id from eval_experiment action "list".',
          },
          participantId: {
            type: 'string',
            description: 'update/remove: participant id from the experiment participants.',
          },
          target: EVAL_TARGET_SCHEMA,
          label: { type: 'string', description: 'add/update: optional column label.' },
        },
        required: ['action'],
      },
      execute: (raw) => runToolGuard(async () => await executeParticipant(evalLab, scope(), raw)),
    }),
  ];
}
