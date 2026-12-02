import { ForbiddenException, Injectable } from '@harnesys/brix';
import type { HostJob, HostJobStep } from '@harnesys/contracts';
import { NotRelayOrgException } from '../../domain/fleet/fleet.error.ts';
import { OrgAudit } from '../../domain/fleet/org-audit.port.ts';
import { HostNotFoundException } from '../../domain/host/host.error.ts';
import { HostConnectionRepositoryPort } from '../../domain/host/host-connection-repository.port.ts';
import { HostEventsPort } from '../../domain/host/host-events.port.ts';
import { authorize } from '../../domain/identity/authorize.ts';
import type { Principal } from '../../domain/identity/principal.ts';
import { OrgMachineStore } from '../../domain/machine/org-machine-store.port.ts';
import { OrgNotFoundException } from '../../domain/org/org.error.ts';
import { orgAuditRow } from '../fleet/org-audit-row.ts';
import {
  type HostJobRunControl,
  HostJobRunner,
  HostNotFleetNodeException,
  HostProvisionEnginePort,
} from './host-job-runner.ts';

export interface UpdateFleetNodeInput {
  principal: Principal;
  orgId: string;
  hostId: string;
}

const STEPS: HostJobStep[] = [
  { id: 'install', label: 'Install the relay version', state: 'pending' },
  { id: 'service', label: 'Restart the worker service', state: 'pending' },
  { id: 'await-node', label: 'Wait for the node to come online', state: 'pending' },
];

@Injectable()
export class UpdateFleetNodeUseCase {
  constructor(
    private readonly store: OrgMachineStore,
    private readonly connections: HostConnectionRepositoryPort,
    private readonly runner: HostJobRunner,
    private readonly engine: HostProvisionEnginePort,
    private readonly events: HostEventsPort,
    private readonly audit: OrgAudit,
  ) {}

  async execute(input: UpdateFleetNodeInput): Promise<HostJob> {
    if (!authorize(input.principal, 'fleet.manage', { orgId: input.orgId })) {
      throw new ForbiddenException('fleet.manage capability is required');
    }
    const entry = this.store.get(input.orgId);
    if (!entry) {
      throw new OrgNotFoundException(input.orgId);
    }
    if (entry.role !== 'relay') {
      throw new NotRelayOrgException(input.orgId);
    }
    const connection = await this.connections.findById(input.orgId, input.hostId);
    if (connection === null) {
      throw new HostNotFoundException(input.hostId);
    }
    if (connection.fleet === null || connection.nodeId === null) {
      throw new HostNotFleetNodeException(input.hostId);
    }
    const job = await this.runner.start({
      orgId: input.orgId,
      hostId: input.hostId,
      kind: 'update',
      steps: STEPS,
      resumeStepId: 'install',
      execute: (control) => this.executeJob(input, control),
      onSettled: (settled) => this.settle(input, settled),
    });
    this.events.emitHostsChanged(input.orgId);
    return job;
  }

  private async executeJob(input: UpdateFleetNodeInput, control: HostJobRunControl): Promise<void> {
    const connection = await this.connections.findById(input.orgId, input.hostId);
    if (connection === null) {
      throw new HostNotFoundException(input.hostId);
    }
    await this.engine.runUpdate({
      principal: input.principal,
      orgId: input.orgId,
      hostId: input.hostId,
      jobId: control.jobId,
      connection,
      control,
    });
  }

  private async settle(input: UpdateFleetNodeInput, job: HostJob): Promise<void> {
    this.events.emitHostsChanged(input.orgId);
    void this.audit
      .append(
        input.orgId,
        orgAuditRow(new Date().toISOString(), {
          actorKind: input.principal.kind,
          actorId:
            input.principal.kind === 'user' ? input.principal.userId : input.principal.nodeId,
          viaNodeId: null,
          action: 'host.update',
          resource: input.hostId,
          result: job.state === 'succeeded' ? 'ok' : 'failed',
        }),
      )
      .catch(() => {});
  }
}
