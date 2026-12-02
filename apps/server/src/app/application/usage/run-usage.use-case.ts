import { Injectable } from '@harnesys/brix';
import { UsagePort } from '../../domain/usage/usage-port.ts';

export interface RunUsage {
  runId: string;
  tokens: number;
  costUsd: number;
}

@Injectable()
export class RunUsageUseCase {
  constructor(private readonly usage: UsagePort) {}

  async execute(orgId: string, runId: string): Promise<RunUsage> {
    return {
      runId,
      tokens: await this.usage.sumRunTokens(orgId, runId),
      costUsd: await this.usage.sumCostUsdByRunIds(orgId, [runId]),
    };
  }
}
