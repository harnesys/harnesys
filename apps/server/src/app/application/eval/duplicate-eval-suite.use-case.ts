import { Injectable } from '@harnesys/brix';
import type { EvalSuiteView } from '@harnesys/contracts';
import { EvalSuiteRepositoryPort } from '../../domain/eval/eval-suite-repository.port.ts';
import type { UserPrincipal } from '../../domain/identity/principal.ts';
import {
  createEvalSuiteView,
  requireEvalSuite,
  requireEvalSuiteVersion,
} from './eval-suite.helpers.ts';

export interface DuplicateEvalSuiteRequest {
  orgId: string;
  suiteId: string;
  principal: UserPrincipal;
  name: string;
}

@Injectable()
export class DuplicateEvalSuiteUseCase {
  constructor(private readonly suites: EvalSuiteRepositoryPort) {}

  async execute(request: DuplicateEvalSuiteRequest): Promise<EvalSuiteView> {
    const suite = await requireEvalSuite(this.suites, request.orgId, request.suiteId);
    const latest = await requireEvalSuiteVersion(
      this.suites,
      request.orgId,
      request.suiteId,
      suite.latestVersion,
    );
    const name = request.name.trim();
    return await createEvalSuiteView(this.suites, {
      orgId: request.orgId,
      principal: request.principal,
      name,
      description: latest.definition.description,
      sourceKind: 'custom',
      definition: { ...latest.definition, name, description: latest.definition.description },
    });
  }
}
