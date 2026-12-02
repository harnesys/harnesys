import { Injectable, type ModuleInitHook } from '@harnesys/brix';
import { HostConnectionRepositoryPort } from '../../domain/host/host-connection-repository.port.ts';
import { HostJobStorePort } from '../../domain/host/host-job-store.port.ts';
import { OrgMachineStore } from '../../domain/machine/org-machine-store.port.ts';

const INTERRUPTED_MESSAGE =
  'The relay restarted while this job was running. Retry the job to continue.';

@Injectable()
export class HostRecoveryService implements ModuleInitHook {
  constructor(
    private readonly orgs: OrgMachineStore,
    private readonly connections: HostConnectionRepositoryPort,
    private readonly jobs: HostJobStorePort,
  ) {}

  async onModuleInit(): Promise<void> {
    for (const entry of this.orgs.list()) {
      for (const connection of await this.connections.list(entry.orgId)) {
        if (connection.status.state !== 'idle') {
          await this.connections.setStatus(entry.orgId, connection.id, { state: 'idle' });
        }
      }
      await this.jobs.interruptRunning(entry.orgId, INTERRUPTED_MESSAGE);
    }
  }
}
