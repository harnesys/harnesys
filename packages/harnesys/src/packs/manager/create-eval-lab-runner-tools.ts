import type { CapabilityScope } from '../../domain/pack.ts';
import type { EvalLabListRunnerModelsInput, EvalLabToolsPort } from '../../ports/eval-lab-tools.ts';
import { type ToolDefinition, tool } from '../../ports/tools.ts';
import {
  descriptionOf,
  hasAction,
  invalidActionError,
  requireField,
} from './create-eval-lab-tool-shared.ts';
import { runToolGuard } from './manager-tool-guard.ts';

export const EVAL_RUNNER_ACTIONS = ['list', 'models'] as const;
export type EvalRunnerAction = (typeof EVAL_RUNNER_ACTIONS)[number];

interface EvalRunnerToolInput {
  action?: unknown;
  runnerId?: string;
  query?: string;
  limit?: number;
}

async function executeRunnerModels(
  evalLab: EvalLabToolsPort,
  scope: CapabilityScope,
  input: EvalRunnerToolInput,
): Promise<unknown> {
  const runnerId = requireField(
    input as Record<string, unknown>,
    'runnerId',
    'eval_runner action "models"',
  );
  if (typeof runnerId !== 'string') {
    return runnerId;
  }
  const modelsInput = input as Partial<EvalLabListRunnerModelsInput>;
  return await evalLab.listRunnerModels(scope, {
    runnerId,
    ...(modelsInput.query === undefined ? {} : { query: modelsInput.query }),
    ...(modelsInput.limit === undefined ? {} : { limit: modelsInput.limit }),
  });
}

async function executeRunner(
  evalLab: EvalLabToolsPort,
  scope: CapabilityScope,
  raw: unknown,
): Promise<unknown> {
  const input = (raw ?? {}) as EvalRunnerToolInput;
  const action = input.action;
  if (!hasAction(EVAL_RUNNER_ACTIONS, action)) {
    throw new Error(
      invalidActionError(
        EVAL_RUNNER_ACTIONS,
        action,
        'Use action "list" to list external runners, or "models" with runnerId to inspect a runner model catalog.',
      ),
    );
  }
  if (action === 'list') {
    return await evalLab.listRunners(scope);
  }
  return await executeRunnerModels(evalLab, scope, input);
}

export function createEvalLabRunnerTools(
  evalLab: EvalLabToolsPort,
  resolveScope: () => CapabilityScope,
): ToolDefinition[] {
  const scope = resolveScope;
  return [
    tool('eval_runner', {
      sideEffect: 'read',
      group: 'manager',
      description: descriptionOf('eval_runner'),
      input: {
        type: 'object',
        properties: {
          action: {
            type: 'string',
            enum: [...EVAL_RUNNER_ACTIONS],
            description:
              'list = list external runners on the server host (read); models = list/search one runner model catalog by runnerId (read).',
          },
          runnerId: {
            type: 'string',
            description: 'models: runner id from eval_runner action "list".',
          },
          query: {
            type: 'string',
            description: 'models: case-insensitive model filter.',
          },
          limit: {
            type: 'number',
            description: 'models: maximum models to return (default 50, max 200).',
          },
        },
        required: ['action'],
      },
      execute: (raw) => runToolGuard(async () => await executeRunner(evalLab, scope(), raw)),
    }),
  ];
}
