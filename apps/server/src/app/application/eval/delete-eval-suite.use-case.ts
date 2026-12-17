import { Injectable } from '@harnesys/brix';
import { EvalSuiteRepositoryPort } from '../../domain/eval/eval-suite-repository.port.ts';
import type { UserPrincipal } from '../../domain/identity/principal.ts';
import { requireEvalSuite } from './eval-suite.helpers.ts';

export interface DeleteEvalSuiteRequest {
  orgId: string;
  principal?: UserPrincipal;
  suiteId: string;
}

export interface DeleteEvalSuiteResult {
  ok: true;
}

@Injectable()
export class DeleteEvalSuiteUseCase {
  constructor(private readonly suites: EvalSuiteRepositoryPort) {}

  async execute(request: DeleteEvalSuiteRequest): Promise<DeleteEvalSuiteResult> {
    await requireEvalSuite(this.suites, request.orgId, request.suiteId);
    await this.suites.deleteSuite(request.orgId, request.suiteId);
    return { ok: true };
  }
}
