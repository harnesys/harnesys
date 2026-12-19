import { Injectable, Logger, type ModuleDestroyHook, type ModuleInitHook } from '@harnesys/brix';
import { IssueRepositoryPort } from '../../domain/issue/issue-repository.port.ts';
import type { IssueScriptRun } from '../../domain/issue/issue-script-run.ts';
import { IssueScriptRunRepositoryPort } from '../../domain/issue/issue-script-run-repository.port.ts';
import { BoardScriptSettleBus } from './board-script-settle-bus.ts';
import { ReconcileIssueUseCase } from './reconcile-issue.use-case.ts';
import { RunSettledRulesUseCase } from './run-settled-rules.use-case.ts';

@Injectable()
export class BoardScriptSettledCoordinator implements ModuleInitHook, ModuleDestroyHook {
  private readonly logger: Logger;
  private unsubscribe: (() => void) | null = null;

  constructor(
    private readonly bus: BoardScriptSettleBus,
    private readonly runSettledRules: RunSettledRulesUseCase,
    private readonly reconcile: ReconcileIssueUseCase,
    private readonly scriptRuns: IssueScriptRunRepositoryPort,
    private readonly issues: IssueRepositoryPort,
    logger: Logger,
  ) {
    this.logger = logger.child('board-script-settled');
  }

  onModuleInit(): void {
    this.unsubscribe = this.bus.subscribe((orgId, run) => {
      void this.handle(orgId, run);
    });
  }

  onModuleDestroy(): void {
    this.unsubscribe?.();
    this.unsubscribe = null;
  }

  async handle(orgId: string, run: IssueScriptRun): Promise<void> {
    const matchedRuleIds = await this.matchBranches(orgId, run);
    if (matchedRuleIds.length > 0) {
      await this.recordMatchedBranch(orgId, run.id, matchedRuleIds[0] ?? null);
      return;
    }
    if (run.phase !== 'gate') {
      return;
    }
    if (run.outcome === 'completed') {
      await this.continueGate(orgId, run);
      return;
    }
    await this.blockGate(orgId, run);
  }

  private async matchBranches(orgId: string, run: IssueScriptRun): Promise<string[]> {
    try {
      return (await this.runSettledRules.handleScriptSettled(orgId, run)).matchedRuleIds;
    } catch (error) {
      this.logger.warn(
        {
          orgId,
          issueId: run.issueId,
          step: run.step,
          error: error instanceof Error ? error.message : String(error),
        },
        'script_settled rules failed',
      );
      return [];
    }
  }

  private async recordMatchedBranch(
    orgId: string,
    runId: string,
    ruleId: string | null,
  ): Promise<void> {
    try {
      await this.scriptRuns.setMatchedRule(orgId, runId, ruleId, new Date().toISOString());
    } catch (error) {
      this.logger.warn(
        { orgId, runId, error: error instanceof Error ? error.message : String(error) },
        'matched script branch could not be recorded',
      );
    }
  }

  private async continueGate(orgId: string, run: IssueScriptRun): Promise<void> {
    try {
      await this.reconcile.execute({ orgId, issueId: run.issueId });
    } catch (error) {
      this.logger.warn(
        {
          orgId,
          issueId: run.issueId,
          step: run.step,
          error: error instanceof Error ? error.message : String(error),
        },
        'reconcile after completed gate failed',
      );
    }
  }

  private async blockGate(orgId: string, run: IssueScriptRun): Promise<void> {
    const reason = `script step ${run.step} ${run.outcome ?? 'failed'}: no matching script_settled branch`;
    try {
      await this.issues.update(orgId, run.issueId, {
        blockedReason: reason,
        updatedAt: new Date().toISOString(),
      });
    } catch (error) {
      this.logger.warn(
        {
          orgId,
          issueId: run.issueId,
          step: run.step,
          error: error instanceof Error ? error.message : String(error),
        },
        'failed gate blocked reason could not be stored',
      );
    }
  }
}
