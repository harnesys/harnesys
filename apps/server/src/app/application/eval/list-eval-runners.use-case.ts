import { Injectable } from '@harnesys/brix';
import type { EvalExternalRunnersResponse, EvalRunnerModelsResponse } from '@harnesys/contracts';
import { EvalRunnerPort } from '../../domain/eval/eval-runner.port.ts';

@Injectable()
export class ListEvalRunnersUseCase {
  constructor(private readonly runner: EvalRunnerPort) {}

  async execute(input: { orgId: string }): Promise<EvalExternalRunnersResponse> {
    return { runners: await this.runner.listExternalRunners(input.orgId) };
  }
}

@Injectable()
export class ListEvalRunnerModelsUseCase {
  constructor(private readonly runner: EvalRunnerPort) {}

  async execute(input: { orgId: string; runnerId: string }): Promise<EvalRunnerModelsResponse> {
    const result = this.runner.listExternalRunnerModels
      ? await this.runner.listExternalRunnerModels(input.orgId, input.runnerId)
      : { supported: false, models: [], reason: 'This runner does not expose a model catalog.' };
    return {
      runnerId: input.runnerId,
      supported: result.supported,
      models: result.models,
      ...(result.reason === undefined ? {} : { reason: result.reason }),
    };
  }
}
