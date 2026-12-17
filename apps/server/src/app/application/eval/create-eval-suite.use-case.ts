import { Injectable } from '@harnesys/brix';
import type { EvalSuiteDefinition, EvalSuiteView } from '@harnesys/contracts';
import { EvalSuiteRepositoryPort } from '../../domain/eval/eval-suite-repository.port.ts';
import type { UserPrincipal } from '../../domain/identity/principal.ts';
import { createEvalSuiteView } from './eval-suite.helpers.ts';

export interface CreateEvalSuiteRequest {
  orgId: string;
  principal: UserPrincipal;
  name: string;
  description: string;
  definition: EvalSuiteDefinition;
}

@Injectable()
export class CreateEvalSuiteUseCase {
  constructor(private readonly suites: EvalSuiteRepositoryPort) {}

  async execute(request: CreateEvalSuiteRequest): Promise<EvalSuiteView> {
    return await createEvalSuiteView(this.suites, {
      orgId: request.orgId,
      principal: request.principal,
      name: request.name,
      description: request.description,
      sourceKind: 'custom',
      definition: request.definition,
    });
  }
}
