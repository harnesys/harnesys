import { Injectable } from '@harnesys/brix';
import type { AgentBundle, AgentBundleAnalysis } from '@harnesys/contracts';
import { AgentBundleAnalysisService } from './agent-bundle-analysis.service.ts';

export interface AnalyzeAgentBundleRequest {
  orgId: string;
  bundle: AgentBundle;
}

@Injectable()
export class AnalyzeAgentBundleUseCase {
  constructor(private readonly analysis: AgentBundleAnalysisService) {}

  execute(request: AnalyzeAgentBundleRequest): Promise<AgentBundleAnalysis> {
    return this.analysis.analyze(request.orgId, request.bundle);
  }
}
