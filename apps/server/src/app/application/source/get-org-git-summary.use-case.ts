import { Injectable } from '@harnesys/brix';
import { SourceRegistryPort } from '../../domain/source/source-registry.port.ts';
import { hasGitVcs } from '../../domain/source/vcs-capability.ts';
import { GetGitSourceSummaryUseCase } from './get-git-source-summary.use-case.ts';
import { type GitSourceSummary, mergeSummaryResults } from './git-summary.util.ts';

export interface GetOrgGitSummaryInput {
  orgId: string;
}

@Injectable()
export class GetOrgGitSummaryUseCase {
  constructor(
    private readonly sources: SourceRegistryPort,
    private readonly getSourceSummary: GetGitSourceSummaryUseCase,
  ) {}

  async execute(input: GetOrgGitSummaryInput): Promise<GitSourceSummary[]> {
    const records = (await this.sources.list(input.orgId)).filter((record) => hasGitVcs(record));
    const results = await Promise.all(
      records.map((record) =>
        this.getSourceSummary.execute({ orgId: input.orgId, sourceId: record.id }),
      ),
    );
    return mergeSummaryResults(results);
  }
}
