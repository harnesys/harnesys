import { Injectable } from '@harnesys/brix';
import type { IssueRouteEntry, IssueRouteResponse } from '@harnesys/contracts';
import { IssueNotFoundException } from '../../domain/issue/issue.error.ts';
import { IssueExecutionJournalPort } from '../../domain/issue/issue-execution-journal.port.ts';
import { IssueRepositoryPort } from '../../domain/issue/issue-repository.port.ts';
import type { UsageRunCost } from '../../domain/usage/usage-port.ts';
import { UsagePort } from '../../domain/usage/usage-port.ts';

export interface IssueRouteRequest {
  orgId: string;
  issueId: string;
  includeCost: boolean;
}

@Injectable()
export class IssueRouteUseCase {
  constructor(
    private readonly issues: IssueRepositoryPort,
    private readonly journal: IssueExecutionJournalPort,
    private readonly usage: UsagePort,
  ) {}

  async execute(request: IssueRouteRequest): Promise<IssueRouteResponse> {
    const issue = await this.issues.findById(request.orgId, request.issueId);
    if (issue === undefined) {
      throw new IssueNotFoundException(request.issueId);
    }
    const executions = await this.journal.listByIssue(request.orgId, request.issueId);
    const steps = executions
      .filter((execution) => execution.runId !== null)
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
    const costs = await this.costsByRunId(request.orgId, steps, request.includeCost);
    const entries = steps.map((execution): IssueRouteEntry => {
      const cost: UsageRunCost | undefined =
        request.includeCost && execution.runId !== null ? costs.get(execution.runId) : undefined;
      return {
        statusKey: execution.requestedStatus,
        runId: execution.runId,
        agentId: execution.agentId,
        ruleId: execution.ruleId,
        outcome: execution.outcome ?? null,
        stopReason: execution.stopReason ?? null,
        enteredAt: execution.createdAt,
        settledAt: execution.settledAt ?? null,
        costUsd: cost?.costUsd ?? null,
      };
    });
    return {
      issueId: request.issueId,
      entries,
      totals: {
        runs: entries.length,
        costUsd: request.includeCost
          ? entries.reduce((sum, entry) => sum + (entry.costUsd ?? 0), 0)
          : null,
      },
    };
  }

  private async costsByRunId(
    orgId: string,
    steps: readonly { runId: string | null }[],
    includeCost: boolean,
  ): Promise<Map<string, UsageRunCost>> {
    const runIds = steps
      .map((step) => step.runId)
      .filter((runId): runId is string => runId !== null);
    if (!includeCost || runIds.length === 0) {
      return new Map();
    }
    return new Map(
      (await this.usage.runCostsByRunIds(orgId, runIds)).map((row) => [row.runId, row]),
    );
  }
}
