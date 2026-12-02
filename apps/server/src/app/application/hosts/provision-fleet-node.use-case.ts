import { ForbiddenException, Injectable } from '@harnesys/brix';
import type { HostFacts, HostJob, HostJobStep, ProvisionHostBody } from '@harnesys/contracts';
import { APP_VERSION } from '../../../const.ts';
import { NotRelayOrgException } from '../../domain/fleet/fleet.error.ts';
import { OrgAudit } from '../../domain/fleet/org-audit.port.ts';
import { HostNotFoundException } from '../../domain/host/host.error.ts';
import { HostConnectionRepositoryPort } from '../../domain/host/host-connection-repository.port.ts';
import { HostEventsPort } from '../../domain/host/host-events.port.ts';
import {
  buildProvisionPlan,
  type ProvisionWizardChoices,
} from '../../domain/host/provision-plan.ts';
import { authorize } from '../../domain/identity/authorize.ts';
import type { Principal } from '../../domain/identity/principal.ts';
import { MachineConfigPort } from '../../domain/machine/machine-config.port.ts';
import { OrgMachineStore } from '../../domain/machine/org-machine-store.port.ts';
import { OrgNotFoundException } from '../../domain/org/org.error.ts';
import { orgAuditRow } from '../fleet/org-audit-row.ts';
import { listenPortOf, relayUrlHint } from '../fleet/relay-url-hint.ts';
import {
  type HostJobRunControl,
  HostJobRunner,
  HostProvisionEnginePort,
} from './host-job-runner.ts';

export interface ProvisionFleetNodeInput {
  principal: Principal;
  orgId: string;
  hostId: string;
  body: ProvisionHostBody;
}

const PLACEHOLDER_FACTS: HostFacts = {
  os: 'linux',
  arch: 'x64',
  home: '/',
  shell: '/bin/sh',
  collectedAt: '1970-01-01T00:00:00.000Z',
};

@Injectable()
export class ProvisionFleetNodeUseCase {
  constructor(
    private readonly store: OrgMachineStore,
    private readonly machine: MachineConfigPort,
    private readonly connections: HostConnectionRepositoryPort,
    private readonly runner: HostJobRunner,
    private readonly engine: HostProvisionEnginePort,
    private readonly events: HostEventsPort,
    private readonly audit: OrgAudit,
  ) {}

  async execute(input: ProvisionFleetNodeInput): Promise<HostJob> {
    if (!authorize(input.principal, 'fleet.manage', { orgId: input.orgId })) {
      throw new ForbiddenException('fleet.manage capability is required');
    }
    this.assertRelay(input.orgId);
    const connection = await this.connections.findById(input.orgId, input.hostId);
    if (connection === null) {
      throw new HostNotFoundException(input.hostId);
    }
    const choices = this.choicesOf(input, connection.name);
    const steps = provisionalSteps(choices, connection.facts);
    const job = await this.runner.start({
      orgId: input.orgId,
      hostId: input.hostId,
      kind: 'provision',
      steps,
      resumeStepId: 'preflight',
      execute: (control) => this.executeJob(input, control),
      onSettled: (settled) => this.settle(input, settled),
    });
    this.events.emitHostsChanged(input.orgId);
    void this.audit
      .append(
        input.orgId,
        orgAuditRow(new Date().toISOString(), {
          actorKind: input.principal.kind,
          actorId: actorIdOf(input.principal),
          viaNodeId: null,
          action: 'host.provision.started',
          resource: input.hostId,
          result: 'ok',
        }),
      )
      .catch(() => {});
    return job;
  }

  private async executeJob(
    input: ProvisionFleetNodeInput,
    control: HostJobRunControl,
  ): Promise<void> {
    const connection = await this.connections.findById(input.orgId, input.hostId);
    if (connection === null) {
      throw new HostNotFoundException(input.hostId);
    }
    await this.engine.runProvision({
      principal: input.principal,
      orgId: input.orgId,
      hostId: input.hostId,
      jobId: control.jobId,
      connection,
      choices: this.choicesOf(input, connection.name),
      control,
    });
  }

  private choicesOf(input: ProvisionFleetNodeInput, nodeName: string): ProvisionWizardChoices {
    const machine = this.machine.get();
    return {
      connectivity: input.body.connectivity,
      tunnelPort: input.body.tunnelPort,
      serviceManager: input.body.serviceManager,
      installPrefix: input.body.installPrefix ?? '',
      downloadMode: input.body.downloadMode,
      relayUrl: input.body.relayUrl ?? relayUrlHint(machine, listenPortOf(machine)),
      orgId: input.orgId,
      nodeName,
      docker: input.body.docker,
    };
  }

  private assertRelay(orgId: string): void {
    const entry = this.store.get(orgId);
    if (!entry) {
      throw new OrgNotFoundException(orgId);
    }
    if (entry.role !== 'relay') {
      throw new NotRelayOrgException(orgId);
    }
  }

  private async settle(input: ProvisionFleetNodeInput, job: HostJob): Promise<void> {
    this.events.emitHostsChanged(input.orgId);
    void this.audit
      .append(
        input.orgId,
        orgAuditRow(new Date().toISOString(), {
          actorKind: input.principal.kind,
          actorId: actorIdOf(input.principal),
          viaNodeId: null,
          action: job.state === 'succeeded' ? 'host.provision.succeeded' : 'host.provision.failed',
          resource: input.hostId,
          result: job.state === 'succeeded' ? 'ok' : 'failed',
        }),
      )
      .catch(() => {});
  }
}

function provisionalSteps(choices: ProvisionWizardChoices, facts: HostFacts | null): HostJobStep[] {
  const plan = buildProvisionPlan({
    facts: facts ?? PLACEHOLDER_FACTS,
    checks: [],
    choices,
    relayVersion: APP_VERSION,
  });
  return plan.map((step) => ({ id: step.id, label: step.label, state: 'pending' }));
}

function actorIdOf(principal: Principal): string {
  return principal.kind === 'user' ? principal.userId : principal.nodeId;
}
