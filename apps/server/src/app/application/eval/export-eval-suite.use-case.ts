import { Injectable } from '@harnesys/brix';
import { type EvalSuiteArtifact, EvalSuiteArtifactSchema } from '@harnesys/contracts';
import { EvalSuiteRepositoryPort } from '../../domain/eval/eval-suite-repository.port.ts';
import { requireEvalSuite, requireEvalSuiteVersion } from './eval-suite.helpers.ts';

export interface ExportEvalSuiteRequest {
  orgId: string;
  suiteId: string;
  version?: number;
}

@Injectable()
export class ExportEvalSuiteUseCase {
  constructor(private readonly suites: EvalSuiteRepositoryPort) {}

  async execute(request: ExportEvalSuiteRequest): Promise<EvalSuiteArtifact> {
    const suite = await requireEvalSuite(this.suites, request.orgId, request.suiteId);
    const version = request.version ?? suite.latestVersion;
    const row = await requireEvalSuiteVersion(this.suites, request.orgId, request.suiteId, version);
    return EvalSuiteArtifactSchema.parse({
      schemaVersion: 1,
      kind: 'harnesys.eval-suite',
      source: {
        kind: suite.sourceKind,
        author: suite.createdByUserId,
        exportedAt: new Date().toISOString(),
      },
      definition: row.definition,
    });
  }
}
