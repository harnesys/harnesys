import { Inject, Injectable, Logger, type ModuleInitHook } from '@harnesys/brix';
import { HostConnectionRepositoryPort } from '../../domain/host/host-connection-repository.port.ts';
import { HostJobStorePort } from '../../domain/host/host-job-store.port.ts';
import { OrgMachineStore } from '../../domain/machine/org-machine-store.port.ts';

const INTERRUPTED_MESSAGE =
  'The relay restarted while this job was running. Retry the job to continue.';

@Injectable()
export class HostRecoveryService implements ModuleInitHook {
  private readonly log: Logger;

  constructor(
    private readonly orgs: OrgMachineStore,
    private readonly connections: HostConnectionRepositoryPort,
    private readonly jobs: HostJobStorePort,
    @Inject(Logger) logger: Logger,
  ) {
    this.log = logger.child('host-recovery');
  }

  async onModuleInit(): Promise<void> {
    for (const entry of this.orgs.list()) {
      try {
        for (const connection of await this.connections.list(entry.orgId)) {
          if (connection.status.state !== 'idle') {
            await this.connections.setStatus(entry.orgId, connection.id, { state: 'idle' });
          }
        }
        await this.jobs.interruptRunning(entry.orgId, INTERRUPTED_MESSAGE);
      } catch (error) {
        this.log.warn({ orgId: entry.orgId, error }, 'host recovery skipped; org open failed');
      }
    }
  }
}
