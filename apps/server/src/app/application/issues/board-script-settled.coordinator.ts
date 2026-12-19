import { Injectable, Logger, type ModuleDestroyHook, type ModuleInitHook } from '@harnesys/brix';
import { IssueRepositoryPort } from '../../domain/issue/issue-repository.port.ts';
import type { IssueScriptRun } from '../../domain/issue/issue-script-run.ts';
import { IssueScriptRunRepositoryPort } from '../../domain/issue/issue-script-run-repository.port.ts';
import { isScriptBlockReason, scriptGateFailureBlockReason } from './board-script-gate-rules.ts';
import { BoardScriptSettleBus } from './board-script-settle-bus.ts';
import { ReconcileIssueUseCase } from './reconcile-issue.use-case.ts';
import { RunSettledRulesUseCase } from './run-settled-rules.use-case.ts';

const RETRY_DELAY_MS = 2000;

@Injectable()
export class BoardScriptSettledCoordinator implements ModuleInitHook, ModuleDestroyHook {
  private readonly logger: Logger;
  private readonly inFlight = new Set<string>();
  private readonly retries = new Map<string, ReturnType<typeof setTimeout>>();
  private unsubscribe: (() => void) | null = null;
  private destroyed = false;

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
    this.destroyed = true;
    this.unsubscribe?.();
    this.unsubscribe = null;
    for (const timer of this.retries.values()) {
      clearTimeout(timer);
    }
    this.retries.clear();
  }

  async handle(orgId: string, run: IssueScriptRun): Promise<void> {
    if (run.handledAt !== null || this.inFlight.has(run.id)) {
      return;
    }
    this.inFlight.add(run.id);
    try {
      const current = (await this.scriptRuns.findById(orgId, run.id)) ?? run;
      if (current.handledAt !== null) {
        return;
      }
      await this.process(orgId, current);
    } catch (error) {
      this.logger.warn(
        {
          orgId,
          runId: run.id,
          issueId: run.issueId,
          step: run.step,
          error: error instanceof Error ? error.message : String(error),
        },
        'script settlement handling failed; will retry',
      );
      this.scheduleRetry(orgId, run);
    } finally {
      this.inFlight.delete(run.id);
    }
  }

  private async process(orgId: string, run: IssueScriptRun): Promise<void> {
    const route = await this.runSettledRules.handleScriptSettled(orgId, run, {
      onMatched: async (ruleId) => {
        await this.recordMatchedBranch(orgId, run.id, ruleId);
      },
    });
    if (route.kind === 'stale') {
      await this.markHandled(orgId, run.id);
      return;
    }
    if (route.kind === 'matched') {
      await this.markHandled(orgId, run.id);
      return;
    }
    if (run.phase !== 'gate') {
      await this.markHandled(orgId, run.id);
      return;
    }
    if (run.outcome === 'completed') {
      await this.continueGate(orgId, run);
      await this.markHandled(orgId, run.id);
      return;
    }
    await this.blockGate(orgId, run);
    await this.markHandled(orgId, run.id);
  }

  private scheduleRetry(orgId: string, run: IssueScriptRun): void {
    if (this.destroyed || this.retries.has(run.id)) {
      return;
    }
    const timer = setTimeout(() => {
      this.retries.delete(run.id);
      void this.handle(orgId, run);
    }, RETRY_DELAY_MS);
    this.retries.set(run.id, timer);
  }

  private async markHandled(orgId: string, runId: string): Promise<void> {
    await this.scriptRuns.markHandled(orgId, runId, new Date().toISOString());
  }

  private async recordMatchedBranch(
    orgId: string,
    runId: string,
    ruleId: string | null,
  ): Promise<void> {
    await this.scriptRuns.setMatchedRule(orgId, runId, ruleId, new Date().toISOString());
  }

  private async continueGate(orgId: string, run: IssueScriptRun): Promise<void> {
    const issue = await this.issues.findById(orgId, run.issueId);
    if (issue !== undefined && isScriptBlockReason(issue.blockedReason)) {
      await this.issues.update(orgId, issue.id, {
        blockedReason: null,
        updatedAt: new Date().toISOString(),
      });
    }
    await this.reconcile.execute({
      orgId,
      issueId: run.issueId,
      bypassScriptGate: true,
    });
  }

  private async blockGate(orgId: string, run: IssueScriptRun): Promise<void> {
    const reason = scriptGateFailureBlockReason(run.step, run.outcome);
    await this.issues.update(orgId, run.issueId, {
      blockedReason: reason,
      updatedAt: new Date().toISOString(),
    });
  }
}
