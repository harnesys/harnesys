import type { EvalRunnerModelInfo } from '@harnesys/contracts';
import {
  EvalExternalEffortSchema,
  EvalExternalModelSchema,
  EvalExternalVariantSchema,
} from '@harnesys/contracts';
import type { EvalStreamEvent } from '../../domain/eval/eval-events.ts';
import type {
  EvalCancelReason,
  EvalExternalUnavailableReason,
} from '../../domain/eval/eval-runner.port.ts';

export type ExternalCliCancelReason = EvalCancelReason;
export type ExternalCliUnavailableReason = EvalExternalUnavailableReason;

export interface ExternalCliProbeResult {
  available: boolean;
  unavailableReason?: ExternalCliUnavailableReason;
  minimumVersion?: string;
  installedVersion?: string;
}

export interface ExternalCliEnvironment {
  readonly pathEnv: string;
  readonly binaryPath: string | null;
}

export interface ExternalCliExit {
  code: number | null;
  signal: string | null;
}

export interface ExternalCliStartInput {
  runId: string;
  prompt: string;
  paneDir: string;
  paneHome: string;
  workspaceDir?: string;
  model?: string;
  effort?: string;
  variant?: string;
}

export interface ExternalCliHandle {
  readonly events: AsyncIterable<EvalStreamEvent>;
  cancel(reason: ExternalCliCancelReason): Promise<void>;
  readonly exit: Promise<ExternalCliExit>;
}

export interface ExternalCliListModelsInput {
  paneDir: string;
  paneHome: string;
}

export interface ExternalCliModelListResult {
  supported: boolean;
  models: EvalRunnerModelInfo[];
  reason?: string;
}

export type ExternalCliModelListFailureReason =
  | 'runner_unavailable'
  | 'runner_auth_required'
  | 'runner_models_failed'
  | 'runner_models_timeout';

export class ExternalCliModelListError extends Error {
  constructor(
    readonly reason: ExternalCliModelListFailureReason,
    message: string,
  ) {
    super(message);
    this.name = 'ExternalCliModelListError';
  }
}

export function invalidExternalCliOptionFailure(
  input: ExternalCliStartInput,
  runnerLabel: string,
): EvalStreamEvent | null {
  if (input.model !== undefined && !EvalExternalModelSchema.safeParse(input.model).success) {
    return {
      type: 'run.failed',
      code: 'runner_config_required',
      message: `Invalid ${runnerLabel} model option. Use a safe provider/model identifier.`,
    };
  }
  if (input.effort !== undefined && !EvalExternalEffortSchema.safeParse(input.effort).success) {
    return {
      type: 'run.failed',
      code: 'runner_config_required',
      message: `Invalid ${runnerLabel} effort option. Use a safe effort identifier.`,
    };
  }
  if (input.variant !== undefined && !EvalExternalVariantSchema.safeParse(input.variant).success) {
    return {
      type: 'run.failed',
      code: 'runner_config_required',
      message: `Invalid ${runnerLabel} variant option. Use a safe variant identifier.`,
    };
  }
  return null;
}

export abstract class ExternalCliDriver {
  abstract readonly id: string;
  abstract readonly label: string;
  abstract probe(environment?: ExternalCliEnvironment): Promise<ExternalCliProbeResult>;
  abstract start(
    input: ExternalCliStartInput,
    environment?: ExternalCliEnvironment,
  ): ExternalCliHandle;
  listModels?(
    input: ExternalCliListModelsInput,
    environment?: ExternalCliEnvironment,
  ): Promise<ExternalCliModelListResult>;
}
