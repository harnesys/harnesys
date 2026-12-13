import { Injectable, Logger, type ModuleInitHook } from '@harnesys/brix';
import { RunAdmissionPort } from '../../domain/fleet/run-admission.port.ts';
import { OrgMachineStore } from '../../domain/machine/org-machine-store.port.ts';
import { LocalExecutorPort } from '../../domain/thread/local-executor.port.ts';
import { ThreadRepositoryPort } from '../../domain/thread/thread-repository.port.ts';

@Injectable()
export class RunAdmissionReconciler implements ModuleInitHook {
  private readonly log: Logger;

  constructor(
    private readonly orgs: OrgMachineStore,
    private readonly threads: ThreadRepositoryPort,
    private readonly executor: LocalExecutorPort,
    private readonly admission: RunAdmissionPort,
    logger: Logger,
  ) {
    this.log = logger.child('run-admission-reconciler');
  }

  onModuleInit(): void {
    void this.reconcileAll().catch((error: unknown) => {
      this.log.warn(
        { err: error instanceof Error ? error.message : String(error) },
        'run admission reconcile on start failed',
      );
    });
  }

  async reconcileAll(): Promise<void> {
    for (const entry of this.orgs.list()) {
      await this.reconcileOrg(entry.orgId);
    }
  }

  private async reconcileOrg(orgId: string): Promise<void> {
    try {
      if ((await this.threads.listActiveRuns(orgId)).length > 0) {
        await this.executor.lifecycle(orgId);
      }
      await this.admission.reconcile(orgId);
    } catch (error) {
      this.log.warn(
        { orgId, err: error instanceof Error ? error.message : String(error) },
        'run admission reconcile failed',
      );
    }
  }
}
