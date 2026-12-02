import { ForbiddenException, Injectable } from '@harnesys/brix';
import type { HostJob, HostJobStep, UninstallHostBody } from '@harnesys/contracts';
import { NotRelayOrgException } from '../../domain/fleet/fleet.error.ts';
import { OrgAudit } from '../../domain/fleet/org-audit.port.ts';
import { HostNotFoundException } from '../../domain/host/host.error.ts';
import { HostConnectionRepositoryPort } from '../../domain/host/host-connection-repository.port.ts';
import { HostEventsPort } from '../../domain/host/host-events.port.ts';
import { HostJobStorePort } from '../../domain/host/host-job-store.port.ts';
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

export interface UninstallFleetNodeInput {
  principal: Principal;
  orgId: string;
  hostId: string;
  body: UninstallHostBody;
}

@Injectable()
export class UninstallFleetNodeUseCase {
  constructor(
    private readonly store: OrgMachineStore,
    private readonly connections: HostConnectionRepositoryPort,
    private readonly runner: HostJobRunner,
    private readonly engine: HostProvisionEnginePort,
    private readonly jobs: HostJobStorePort,
    private readonly events: HostEventsPort,
    private readonly audit: OrgAudit,
  ) {}

  async execute(input: UninstallFleetNodeInput): Promise<HostJob> {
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
    if (connection.fleet === null && connection.nodeId === null) {
      throw new HostNotFleetNodeException(input.hostId);
    }
    const job = await this.runner.start({
      orgId: input.orgId,
      hostId: input.hostId,
      kind: 'uninstall',
      steps: stepsFor(input.body.removeData),
      resumeStepId: 'binaries',
      resumeAllowed: (job) =>
        job.steps.some((step) => step.id === 'data') === input.body.removeData,
      execute: (control) => this.executeJob(input, control),
      onSettled: (settled) => this.settle(input, settled),
    });
    this.events.emitHostsChanged(input.orgId);
    return job;
  }

  private async executeJob(
    input: UninstallFleetNodeInput,
    control: HostJobRunControl,
  ): Promise<void> {
    const connection = await this.connections.findById(input.orgId, input.hostId);
    if (connection === null) {
      throw new HostNotFoundException(input.hostId);
    }
    await this.engine.runUninstall({
      principal: input.principal,
      orgId: input.orgId,
      hostId: input.hostId,
      jobId: control.jobId,
      connection,
      control,
      removeData: input.body.removeData,
    });
  }

  private async settle(input: UninstallFleetNodeInput, job: HostJob): Promise<void> {
    if (job.state === 'succeeded' && input.body.deleteConnection) {
      await this.connections.remove(input.orgId, input.hostId);
      await this.jobs.removeForHost(input.orgId, input.hostId);
    }
    this.events.emitHostsChanged(input.orgId);
    void this.audit
      .append(
        input.orgId,
        orgAuditRow(new Date().toISOString(), {
          actorKind: input.principal.kind,
          actorId:
            input.principal.kind === 'user' ? input.principal.userId : input.principal.nodeId,
          viaNodeId: null,
          action: 'host.uninstall',
          resource: input.hostId,
          result: job.state === 'succeeded' ? 'ok' : 'failed',
        }),
      )
      .catch(() => {});
  }
}

function stepsFor(removeData: boolean): HostJobStep[] {
  const steps: HostJobStep[] = [
    { id: 'service', label: 'Stop and remove the worker service', state: 'pending' },
    { id: 'binaries', label: 'Remove the worker binaries', state: 'pending' },
  ];
  if (removeData) {
    steps.push({ id: 'data', label: 'Remove the worker data home', state: 'pending' });
  }
  steps.push(
    { id: 'tunnel', label: 'Drop the relay tunnel', state: 'pending' },
    { id: 'node', label: 'Remove the fleet node', state: 'pending' },
  );
  return steps;
}
