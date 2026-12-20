import { Inject, Injectable, Logger, type ModuleInitHook } from '@harnesys/brix';
import { IssueWorkflowRunRepositoryPort } from '../../domain/issue/issue-workflow-run-repository.port.ts';
import { OrgMachineStore } from '../../domain/machine/org-machine-store.port.ts';
import { BoardWorkflowSettledCoordinator } from './board-workflow-settled.coordinator.ts';
import { BoardWorkflowRunService } from './board-workflow-run.service.ts';

const UNHANDLED_BATCH = 500;

/**
 * Workflow runs are durable: a restart keeps the run alive in the workflow runtime.
 * Rows still marked running are reconciled against the runtime state, then every
 * previously unhandled settlement is replayed through the coordinator so gates do not
 * stay stuck and workflow_settled branches are not lost.
 */
@Injectable()
export class BoardWorkflowRecoveryService implements ModuleInitHook {
  private readonly logger: Logger;

  constructor(
    private readonly orgs: OrgMachineStore,
    private readonly runs: IssueWorkflowRunRepositoryPort,
    private readonly workflows: BoardWorkflowRunService,
    private readonly coordinator: BoardWorkflowSettledCoordinator,
    @Inject(Logger) logger: Logger,
  ) {
    this.logger = logger.child('board-workflow-recovery');
  }

  onModuleInit(): void {
    void this.recover();
  }

  async recover(): Promise<void> {
    for (const org of this.orgs.list()) {
      await this.recoverOrg(org.orgId);
    }
  }

  private async recoverOrg(orgId: string): Promise<void> {
    try {
      const reconciled = await this.workflows.reconcileRunning(orgId);
      if (reconciled.length > 0) {
        this.logger.info(
          { orgId, runs: reconciled.length },
          'board workflow runs settled during restart recovery',
        );
      }
      const pending = await this.runs.listUnhandled(orgId, UNHANDLED_BATCH);
      for (const run of pending) {
        await this.coordinator.handle(orgId, run);
      }
    } catch (error) {
      this.logger.warn(
        { orgId, error: error instanceof Error ? error.message : String(error) },
        'board workflow recovery failed',
      );
    }
  }
}
