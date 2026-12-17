import { Injectable } from '@harnesys/brix';
import type { EvalSuiteArtifact, EvalSuiteView } from '@harnesys/contracts';
import {
  assertEvalSuiteDefinitionValid,
  assertSuiteArtifactImportValid,
} from '../../domain/eval/eval-suite.ts';
import { EvalSuiteRepositoryPort } from '../../domain/eval/eval-suite-repository.port.ts';
import type { UserPrincipal } from '../../domain/identity/principal.ts';
import { createEvalSuiteView } from './eval-suite.helpers.ts';

export interface ImportEvalSuiteRequest {
  orgId: string;
  principal: UserPrincipal;
  artifact: EvalSuiteArtifact;
}

@Injectable()
export class ImportEvalSuiteUseCase {
  constructor(private readonly suites: EvalSuiteRepositoryPort) {}

  async execute(request: ImportEvalSuiteRequest): Promise<EvalSuiteView> {
    assertSuiteArtifactImportValid(request.artifact);
    const definition = assertEvalSuiteDefinitionValid(request.artifact.definition);
    return await createEvalSuiteView(this.suites, {
      orgId: request.orgId,
      principal: request.principal,
      name: definition.name,
      description: definition.description,
      sourceKind: 'imported',
      definition,
    });
  }
}
