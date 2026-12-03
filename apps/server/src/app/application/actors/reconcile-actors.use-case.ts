import { Injectable, Logger } from '@harnesys/brix';
import { OrgMachineStore } from '../../domain/machine/org-machine-store.port.ts';
import { ActorDirectory, type ActorReconcileCounts } from './actor-directory.ts';

export interface ActorReconcileSummary extends ActorReconcileCounts {
  orgs: number;
  failedOrgs: number;
}

@Injectable()
export class ReconcileActorsUseCase {
  constructor(
    private readonly store: OrgMachineStore,
    private readonly directory: ActorDirectory,
    private readonly logger: Logger,
  ) {}

  async execute(): Promise<ActorReconcileSummary> {
    const summary: ActorReconcileSummary = {
      orgs: 0,
      failedOrgs: 0,
      agents: 0,
      members: 0,
      created: 0,
      updated: 0,
      departed: 0,
      unchanged: 0,
    };
    for (const org of this.store.list()) {
      summary.orgs += 1;
      try {
        const counts = await this.directory.reconcileOrg(org.orgId);
        summary.agents += counts.agents;
        summary.members += counts.members;
        summary.created += counts.created;
        summary.updated += counts.updated;
        summary.departed += counts.departed;
        summary.unchanged += counts.unchanged;
        this.logger.info({ orgId: org.orgId, ...counts }, 'actor.sync');
      } catch (error) {
        summary.failedOrgs += 1;
        this.logger.warn({ orgId: org.orgId, error }, 'actor.sync.failed');
      }
    }
    return summary;
  }
}
