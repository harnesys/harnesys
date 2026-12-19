import { Inject, Injectable, Logger, type ModuleInitHook } from '@harnesys/brix';
import { IssueScriptRunRepositoryPort } from '../../domain/issue/issue-script-run-repository.port.ts';
import { OrgMachineStore } from '../../domain/machine/org-machine-store.port.ts';

/**
 * A detached script process cannot survive a server restart. Rows still marked
 * running on boot are settled as failed so a gate does not stay stuck forever.
 */
@Injectable()
export class BoardScriptRecoveryService implements ModuleInitHook {
  private readonly logger: Logger;

  constructor(
    private readonly orgs: OrgMachineStore,
    private readonly runs: IssueScriptRunRepositoryPort,
    @Inject(Logger) logger: Logger,
  ) {
    this.logger = logger.child('board-script-recovery');
  }

  onModuleInit(): void {
    void this.recover();
  }

  private async recover(): Promise<void> {
    for (const org of this.orgs.list()) {
      try {
        const changed = await this.runs.interruptRunning(
          org.orgId,
          new Date().toISOString(),
          'script interrupted by a server restart',
        );
        if (changed > 0) {
          this.logger.warn(
            { orgId: org.orgId, runs: changed },
            'interrupted board script runs were marked failed after restart',
          );
        }
      } catch (error) {
        this.logger.warn(
          { orgId: org.orgId, error: error instanceof Error ? error.message : String(error) },
          'board script recovery failed',
        );
      }
    }
  }
}
