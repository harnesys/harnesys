import { Inject, Injectable, Logger, type ModuleInitHook } from '@harnesys/brix';
import { IssueScriptRunRepositoryPort } from '../../domain/issue/issue-script-run-repository.port.ts';
import { OrgMachineStore } from '../../domain/machine/org-machine-store.port.ts';
import { BoardScriptRunService } from './board-script-run.service.ts';
import { BoardScriptSettledCoordinator } from './board-script-settled.coordinator.ts';

const UNHANDLED_BATCH = 500;

/**
 * A detached script process cannot survive a server restart. Rows still marked
 * running on boot are settled as failed, then every interrupted or previously
 * unhandled settlement is replayed through the coordinator so gates do not stay
 * stuck and script_settled branches are not lost.
 */
@Injectable()
export class BoardScriptRecoveryService implements ModuleInitHook {
  private readonly logger: Logger;

  constructor(
    private readonly orgs: OrgMachineStore,
    private readonly runs: IssueScriptRunRepositoryPort,
    private readonly scripts: BoardScriptRunService,
    private readonly coordinator: BoardScriptSettledCoordinator,
    @Inject(Logger) logger: Logger,
  ) {
    this.logger = logger.child('board-script-recovery');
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
      const interrupted = await this.scripts.recoverInterrupted(orgId);
      if (interrupted.length > 0) {
        this.logger.warn(
          { orgId, runs: interrupted.length },
          'interrupted board script runs were marked failed after restart',
        );
      }
      const pending = await this.runs.listUnhandled(orgId, UNHANDLED_BATCH);
      for (const run of pending) {
        await this.coordinator.handle(orgId, run);
      }
    } catch (error) {
      this.logger.warn(
        { orgId, error: error instanceof Error ? error.message : String(error) },
        'board script recovery failed',
      );
    }
  }
}
