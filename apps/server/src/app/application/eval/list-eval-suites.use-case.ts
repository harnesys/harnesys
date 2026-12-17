import { Injectable } from '@harnesys/brix';
import type { EvalSuitesResponse } from '@harnesys/contracts';
import { EvalSuiteRepositoryPort } from '../../domain/eval/eval-suite-repository.port.ts';

export interface ListEvalSuitesRequest {
  orgId: string;
}

@Injectable()
export class ListEvalSuitesUseCase {
  constructor(private readonly suites: EvalSuiteRepositoryPort) {}

  async execute(request: ListEvalSuitesRequest): Promise<EvalSuitesResponse> {
    return { items: await this.suites.listSuites(request.orgId) };
  }
}
