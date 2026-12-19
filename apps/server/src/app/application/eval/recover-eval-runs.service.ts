import { Injectable, Logger, type ModuleInitHook } from '@harnesys/brix';
import type { MachineOrgEntry } from '@harnesys/contracts';
import { EvalRepositoryPort } from '../../domain/eval/eval-repository.port.ts';
import { OrgMachineStore } from '../../domain/machine/org-machine-store.port.ts';

@Injectable()
export class RecoverEvalRunsService implements ModuleInitHook {
  private readonly log: Logger;

  constructor(
    private readonly repository: EvalRepositoryPort,
    private readonly orgs: OrgMachineStore,
    logger: Logger,
  ) {
    this.log = logger.child('eval-recovery');
  }

  async onModuleInit(): Promise<void> {
    const entries = this.readOrgs();
    if (entries === null) {
      return;
    }
    for (const entry of entries) {
      try {
        await this.repository.recoverOrphanRuns(entry.orgId);
        await this.cancelRecoveredQueuedRuns(entry.orgId);
      } catch (error) {
        this.log.warn(
          {
            orgId: entry.orgId,
            error: error instanceof Error ? error.message : String(error),
          },
          'eval run recovery failed',
        );
      }
    }
  }

  private async cancelRecoveredQueuedRuns(orgId: string): Promise<void> {
    const benches = await this.repository.listBenches(orgId, { includeArchived: true });
    for (const bench of benches) {
      if (bench.status !== 'running') {
        continue;
      }
      try {
        await this.repository.cancelQueuedRuns(orgId, bench.id, null, 'server_restarted');
      } catch (error) {
        this.log.warn(
          {
            orgId,
            benchId: bench.id,
            error: error instanceof Error ? error.message : String(error),
          },
          'eval queued run recovery failed',
        );
      }
    }
  }

  private readOrgs(): MachineOrgEntry[] | null {
    try {
      return this.orgs.list();
    } catch (error) {
      this.log.warn(
        { error: error instanceof Error ? error.message : String(error) },
        'eval run recovery skipped: org list failed',
      );
      return null;
    }
  }
}
