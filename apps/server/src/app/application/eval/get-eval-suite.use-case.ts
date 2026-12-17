import { Injectable } from '@harnesys/brix';
import type { GetEvalSuiteResponse } from '@harnesys/contracts';
import { EvalLabValidation } from '../../domain/eval/eval-lab.error.ts';
import { EvalSuiteRepositoryPort } from '../../domain/eval/eval-suite-repository.port.ts';
import { requireEvalSuite, toEvalSuiteView } from './eval-suite.helpers.ts';

export interface GetEvalSuiteRequest {
  orgId: string;
  suiteId: string;
  version?: number;
}

@Injectable()
export class GetEvalSuiteUseCase {
  constructor(private readonly suites: EvalSuiteRepositoryPort) {}

  async execute(request: GetEvalSuiteRequest): Promise<GetEvalSuiteResponse> {
    const suite = await requireEvalSuite(this.suites, request.orgId, request.suiteId);
    const versions = [...(await this.suites.listVersions(request.orgId, request.suiteId))].sort(
      (left, right) => left.version - right.version,
    );
    let selected = versions;
    if (request.version !== undefined) {
      const found = versions.find((item) => item.version === request.version);
      if (found === undefined) {
        throw new EvalLabValidation('suite_version_not_found', {
          suiteId: request.suiteId,
          version: request.version,
        });
      }
      selected = [found];
    }
    return { suite: toEvalSuiteView(suite), versions: selected };
  }
}
