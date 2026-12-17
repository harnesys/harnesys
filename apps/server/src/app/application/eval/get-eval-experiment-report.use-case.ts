import { Injectable } from '@harnesys/brix';
import type { EvalExperimentReport } from '@harnesys/contracts';
import { EvalArtifactRepositoryPort } from '../../domain/eval/eval-artifact-repository.port.ts';
import { EvalVariantRepositoryPort } from '../../domain/eval/eval-lab-repository.port.ts';
import { EvalRepositoryPort } from '../../domain/eval/eval-repository.port.ts';
import { EvalScoreRepositoryPort } from '../../domain/eval/eval-score-repository.port.ts';
import { loadEvalExperimentReadModel } from './eval-read.helpers.ts';
import { buildEvalExperimentReport } from './eval-report.builder.ts';

export interface GetEvalExperimentReportRequest {
  orgId: string;
  benchId: string;
}

@Injectable()
export class GetEvalExperimentReportUseCase {
  constructor(
    private readonly repository: EvalRepositoryPort,
    private readonly scores: EvalScoreRepositoryPort,
    private readonly artifacts: EvalArtifactRepositoryPort,
    private readonly variants: EvalVariantRepositoryPort,
  ) {}

  async execute(request: GetEvalExperimentReportRequest): Promise<EvalExperimentReport> {
    const read = await loadEvalExperimentReadModel(
      {
        repository: this.repository,
        scores: this.scores,
        artifacts: this.artifacts,
        variants: this.variants,
      },
      request.orgId,
      request.benchId,
    );
    return buildEvalExperimentReport(read);
  }
}
