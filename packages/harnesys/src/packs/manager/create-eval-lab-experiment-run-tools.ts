import type { CapabilityScope } from '../../domain/pack.ts';
import type {
  EvalLabCreateExperimentInput,
  EvalLabGetExperimentInput,
  EvalLabListExperimentsInput,
  EvalLabToolsPort,
  EvalLabWaitExperimentInput,
} from '../../ports/eval-lab-tools.ts';
import { type ToolDefinition, tool } from '../../ports/tools.ts';
import {
  descriptionOf,
  evalActionSideEffect,
  experimentRequestOf,
  hasAction,
  invalidActionError,
  PARTICIPANT_TARGET_SCHEMA,
  requireField,
  requireTwoFields,
} from './create-eval-lab-tool-shared.ts';
import { runToolGuard } from './manager-tool-guard.ts';

export const EVAL_EXPERIMENT_ACTIONS = [
  'create',
  'start',
  'rerun',
  'run_participant',
  'cancel',
  'cancel_participant',
  'get',
  'list',
  'wait',
] as const;
export const EVAL_EXPERIMENT_READ_ACTIONS = ['get', 'list', 'wait'] as const;
export type EvalExperimentAction = (typeof EVAL_EXPERIMENT_ACTIONS)[number];

interface EvalExperimentToolInput {
  action?: unknown;
  title?: string;
  suite?: unknown;
  variants?: unknown;
  participants?: unknown;
  repeatCount?: number;
  options?: unknown;
  budget?: unknown;
  iterationOfBenchId?: string;
  start?: boolean;
  benchId?: string;
  participantId?: string;
  includeTrials?: boolean;
  timeoutMs?: number;
  limit?: number;
  includeArchived?: boolean;
}

async function executeExperimentCreate(
  evalLab: EvalLabToolsPort,
  scope: CapabilityScope,
  input: EvalExperimentToolInput,
): Promise<unknown> {
  const request = experimentRequestOf(input as Partial<EvalLabCreateExperimentInput>);
  if (request === null) {
    return {
      error:
        'title, suite and at least one variant or participant are required for eval_experiment action "create"',
    };
  }
  return await evalLab.createExperiment(scope, request);
}

async function executeExperimentList(
  evalLab: EvalLabToolsPort,
  scope: CapabilityScope,
  input: EvalExperimentToolInput,
): Promise<unknown> {
  const listInput = input as EvalLabListExperimentsInput;
  return await evalLab.listExperiments(scope, {
    ...(listInput.limit === undefined ? {} : { limit: listInput.limit }),
    ...(listInput.includeArchived === undefined
      ? {}
      : { includeArchived: listInput.includeArchived }),
  });
}

async function executeExperimentParticipant(
  evalLab: EvalLabToolsPort,
  scope: CapabilityScope,
  action: 'run_participant' | 'cancel_participant',
  input: EvalExperimentToolInput,
): Promise<unknown> {
  const ids = requireTwoFields(
    input as Record<string, unknown>,
    'benchId',
    'participantId',
    `eval_experiment action "${action}"`,
  );
  if ('error' in ids) {
    return ids;
  }
  if (action === 'run_participant') {
    return await evalLab.runParticipant(scope, {
      benchId: ids.first,
      participantId: ids.second,
    });
  }
  return await evalLab.cancelParticipant(scope, {
    benchId: ids.first,
    participantId: ids.second,
  });
}

async function executeExperimentBench(
  evalLab: EvalLabToolsPort,
  scope: CapabilityScope,
  action: 'start' | 'rerun' | 'cancel' | 'get' | 'wait',
  input: EvalExperimentToolInput,
): Promise<unknown> {
  const benchId = requireField(
    input as Record<string, unknown>,
    'benchId',
    `eval_experiment action "${action}"`,
  );
  if (typeof benchId !== 'string') {
    return benchId;
  }
  if (action === 'start') {
    return await evalLab.startExperiment(scope, { benchId });
  }
  if (action === 'rerun') {
    return await evalLab.rerunExperiment(scope, { benchId });
  }
  if (action === 'cancel') {
    return await evalLab.cancelExperiment(scope, { benchId });
  }
  if (action === 'get') {
    const getInput = input as Partial<EvalLabGetExperimentInput>;
    return await evalLab.getExperiment(scope, {
      benchId,
      ...(getInput.includeTrials === undefined ? {} : { includeTrials: getInput.includeTrials }),
    });
  }
  const waitInput = input as Partial<EvalLabWaitExperimentInput>;
  return await evalLab.waitExperiment(scope, {
    benchId,
    ...(waitInput.timeoutMs === undefined ? {} : { timeoutMs: waitInput.timeoutMs }),
    ...(waitInput.includeTrials === undefined ? {} : { includeTrials: waitInput.includeTrials }),
  });
}

async function executeExperiment(
  evalLab: EvalLabToolsPort,
  scope: CapabilityScope,
  raw: unknown,
): Promise<unknown> {
  const input = (raw ?? {}) as EvalExperimentToolInput;
  const action = input.action;
  if (!hasAction(EVAL_EXPERIMENT_ACTIONS, action)) {
    throw new Error(
      invalidActionError(
        EVAL_EXPERIMENT_ACTIONS,
        action,
        'Use "create"/"start"/"rerun"/"run_participant"/"cancel"/"cancel_participant" to manage runs, or "get"/"list"/"wait" to read progress.',
      ),
    );
  }
  if (action === 'create') {
    return await executeExperimentCreate(evalLab, scope, input);
  }
  if (action === 'list') {
    return await executeExperimentList(evalLab, scope, input);
  }
  if (action === 'run_participant' || action === 'cancel_participant') {
    return await executeExperimentParticipant(evalLab, scope, action, input);
  }
  return await executeExperimentBench(evalLab, scope, action, input);
}

export function createEvalLabExperimentRunTools(
  evalLab: EvalLabToolsPort,
  resolveScope: () => CapabilityScope,
): ToolDefinition[] {
  const scope = resolveScope;
  return [
    tool('eval_experiment', {
      ...evalActionSideEffect(EVAL_EXPERIMENT_READ_ACTIONS),
      group: 'manager',
      description: descriptionOf('eval_experiment'),
      input: {
        type: 'object',
        properties: {
          action: {
            type: 'string',
            enum: [...EVAL_EXPERIMENT_ACTIONS],
            description:
              'create = create an experiment (write, needs title/suite and variants or participants); start = start a draft (write, benchId); rerun = rerun all planned trials (write, benchId); run_participant = run/retry one column (write, benchId/participantId); cancel = cancel running experiment (write, benchId); cancel_participant = cancel one column (write, benchId/participantId); get = compact report (read, benchId); list = recent experiments (read, optional limit/includeArchived); wait = wait for completion (read, benchId/timeoutMs).',
          },
          title: { type: 'string', description: 'create: experiment title.' },
          suite: {
            type: 'object',
            description: 'create: suite source (presetKey or suiteId/version).',
          },
          variants: {
            type: 'array',
            description:
              'create: saved variantIds or inline {label, sourceAgentId, patch} entries.',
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
            description: 'create: arbitrary agent/variant/external targets with optional labels.',
            items: {
              type: 'object',
              properties: {
                label: { type: 'string' },
                target: PARTICIPANT_TARGET_SCHEMA,
              },
              required: ['target'],
            },
          },
          repeatCount: { type: 'number', description: 'create: repeats per case (1-5).' },
          options: {
            type: 'object',
            description: 'create: { concurrency, seed, temperature }.',
          },
          budget: {
            type: 'object',
            description: 'create: { maxTrials, maxDurationMs, maxCostUsd }.',
          },
          iterationOfBenchId: {
            type: 'string',
            description: 'create: link this round to an earlier experiment.',
          },
          start: {
            type: 'boolean',
            description: 'create: starts by default; false creates a draft.',
          },
          benchId: {
            type: 'string',
            description: 'Experiment id from eval_experiment action "list" or "create".',
          },
          participantId: {
            type: 'string',
            description: 'run_participant/cancel_participant: experiment participant id.',
          },
          includeTrials: {
            type: 'boolean',
            description: 'get/wait: include up to 20 trial summaries.',
          },
          timeoutMs: {
            type: 'number',
            description: 'wait: max wait in ms (default 15000, max 60000).',
          },
          limit: { type: 'number', description: 'list: limit 1-20.' },
          includeArchived: {
            type: 'boolean',
            description: 'list: include archived experiments when true.',
          },
        },
        required: ['action'],
      },
      execute: (raw) => runToolGuard(async () => await executeExperiment(evalLab, scope(), raw)),
    }),
  ];
}
