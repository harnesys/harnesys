import { Injectable } from '@harnesys/brix';
import type { HostDoctorReport, HostFacts } from '@harnesys/contracts';
import { APP_VERSION } from '../../../../const.ts';
import { IssueInviteUseCase } from '../../../application/fleet/issue-invite.use-case.ts';
import { RemoveFleetNodeUseCase } from '../../../application/fleet/remove-fleet-node.use-case.ts';
import {
  type FleetJobEngineInput,
  type HostJobRunControl,
  HostProvisionEnginePort,
  HostProvisionInstallerPort,
  type ProvisionEngineInput,
  type UninstallEngineInput,
} from '../../../application/hosts/host-job-runner.ts';
import { RunHostDoctorUseCase } from '../../../application/hosts/run-host-doctor.use-case.ts';
import { FleetEventsPort } from '../../../domain/fleet/fleet-events.port.ts';
import { FleetHubPort } from '../../../domain/fleet/fleet-hub.port.ts';
import { NodeCommandQueuePort } from '../../../domain/fleet/node-command-queue.port.ts';
import { NodeRepository } from '../../../domain/fleet/node-repository.port.ts';
import { HostConnectionRepositoryPort } from '../../../domain/host/host-connection-repository.port.ts';
import { HostEventsPort } from '../../../domain/host/host-events.port.ts';
import { HostExecPort } from '../../../domain/host/host-exec.port.ts';
import {
  buildProvisionPlan,
  type PreflightStep,
  type ProvisionStep,
} from '../../../domain/host/provision-plan.ts';
import { SftpPort } from '../../../domain/host/sftp.port.ts';
import { sanitizeSshText } from '../../../domain/host/ssh-error.ts';
import { SshMasterPort } from '../../../domain/host/ssh-master.port.ts';
import { SourceMaterializationPort } from '../../../domain/source/source-materialization.port.ts';
import { SourceRegistryPort } from '../../../domain/source/source-registry.port.ts';
import { SourceRegistryEventsPort } from '../../../domain/source/source-registry-events.port.ts';
import {
  type FleetLifecycleDeps,
  runRestartJob,
  runUninstallJob,
  runUpdateJob,
} from './fleet-lifecycle-engine.ts';
import { beginStep, finishStep, HostStepError, stepIsDone } from './provision-exec.ts';
import {
  type ProvisionRunState,
  type ProvisionStepContext,
  prepareProvisionRun,
  runProvisionStep,
} from './provision-steps.ts';

@Injectable()
export class HostProvisionEngineAdapter extends HostProvisionEnginePort {
  constructor(
    private readonly doctor: RunHostDoctorUseCase,
    private readonly invite: IssueInviteUseCase,
    private readonly removeNode: RemoveFleetNodeUseCase,
    private readonly exec: HostExecPort,
    private readonly sftp: SftpPort,
    private readonly master: SshMasterPort,
    private readonly connections: HostConnectionRepositoryPort,
    private readonly hub: FleetHubPort,
    private readonly fleetEvents: FleetEventsPort,
    private readonly nodes: NodeRepository,
    private readonly commands: NodeCommandQueuePort,
    private readonly sources: SourceRegistryPort,
    private readonly materializations: SourceMaterializationPort,
    private readonly registryEvents: SourceRegistryEventsPort,
    private readonly events: HostEventsPort,
    private readonly installer: HostProvisionInstallerPort,
  ) {
    super();
  }

  async runProvision(input: ProvisionEngineInput): Promise<void> {
    const report = await this.checkPreflight(input);
    const plan = buildProvisionPlan({
      facts: report.facts,
      checks: report.checks,
      choices: input.choices,
      relayVersion: APP_VERSION,
    });
    const blockers = planBlockers(report, plan);
    if (blockers.length > 0) {
      await failStep(input.control, 'preflight', `Blocked checks: ${blockers.join('; ')}`);
    }
    if (!stepIsDone(input.control, 'preflight')) {
      await finishStep(
        input.control,
        'preflight',
        `Host checked on ${report.facts.os}/${report.facts.arch}.`,
      );
    }
    const previous = new Map(input.control.steps().map((step) => [step.id, step] as const));
    await input.control.replaceSteps(
      plan.map((step) => {
        const prior = previous.get(step.id);
        return {
          id: step.id,
          label: step.label,
          state: prior?.state ?? 'pending',
          ...(prior?.detail === undefined ? {} : { detail: prior.detail }),
        };
      }),
    );
    const state: ProvisionRunState = { nodeId: null };
    const context = this.contextOf(input, plan, report.facts);
    await prepareProvisionRun(context, state);
    for (const step of plan) {
      await runProvisionStep(step, context, state);
    }
    await input.control.log('Provisioning finished.');
  }

  runUpdate(input: FleetJobEngineInput): Promise<void> {
    return runUpdateJob(input, this.lifecycleDeps());
  }

  runRestart(input: FleetJobEngineInput): Promise<void> {
    return runRestartJob(input, this.lifecycleDeps());
  }

  runUninstall(input: UninstallEngineInput): Promise<void> {
    return runUninstallJob(input, this.lifecycleDeps());
  }

  private async checkPreflight(input: ProvisionEngineInput): Promise<HostDoctorReport> {
    if (!stepIsDone(input.control, 'preflight')) {
      await beginStep(input.control, 'preflight', 'Check the target host');
    }
    try {
      return await this.doctor.execute({
        principal: input.principal,
        orgId: input.orgId,
        hostId: input.hostId,
      });
    } catch (error) {
      return await failStep(
        input.control,
        'preflight',
        error instanceof Error && error.message.trim() !== ''
          ? error.message
          : 'The doctor failed on the target host.',
      );
    }
  }

  private lifecycleDeps(): FleetLifecycleDeps {
    return {
      exec: this.exec,
      sftp: this.sftp,
      master: this.master,
      connections: this.connections,
      hub: this.hub,
      fleetEvents: this.fleetEvents,
      nodes: this.nodes,
      events: this.events,
      installer: this.installer,
      removeNode: this.removeNode,
    };
  }

  private contextOf(
    input: ProvisionEngineInput,
    plan: readonly ProvisionStep[],
    facts: HostFacts,
  ): ProvisionStepContext {
    return {
      orgId: input.orgId,
      hostId: input.hostId,
      control: input.control,
      connection: {
        id: input.connection.id,
        name: input.connection.name,
        nodeId: input.connection.nodeId,
      },
      facts,
      plan,
      exec: this.exec,
      sftp: this.sftp,
      master: this.master,
      connections: this.connections,
      hub: this.hub,
      nodes: this.nodes,
      sources: this.sources,
      materializations: this.materializations,
      registryEvents: this.registryEvents,
      commands: this.commands,
      events: this.events,
      fleetEvents: this.fleetEvents,
      invite: this.invite,
      installer: this.installer,
    };
  }
}

function planBlockers(report: HostDoctorReport, plan: ProvisionStep[]): string[] {
  const labels = report.checks
    .filter((check) => check.status === 'fail')
    .map((check) => `${check.label}: ${check.detail}`);
  const preflight = plan.find((step): step is PreflightStep => step.kind === 'preflight');
  return [...labels, ...(preflight?.blockers ?? [])];
}

async function failStep(
  control: HostJobRunControl,
  stepId: string,
  message: string,
): Promise<never> {
  const clean = sanitizeSshText(message).slice(0, 1000);
  await control.setStep(stepId, 'failed', clean);
  await control.log(clean);
  throw new HostStepError(stepId, clean);
}
