import type { HostFacts } from '@harnesys/contracts';
import type { IssueInviteUseCase } from '../../../application/fleet/issue-invite.use-case.ts';
import type {
  HostJobRunControl,
  HostProvisionInstallerPort,
} from '../../../application/hosts/host-job-runner.ts';
import type { FleetEventsPort } from '../../../domain/fleet/fleet-events.port.ts';
import type { FleetHubPort } from '../../../domain/fleet/fleet-hub.port.ts';
import type { NodeCommandQueuePort } from '../../../domain/fleet/node-command-queue.port.ts';
import type { NodeRepository } from '../../../domain/fleet/node-repository.port.ts';
import type { HostConnectionRepositoryPort } from '../../../domain/host/host-connection-repository.port.ts';
import type { HostEventsPort } from '../../../domain/host/host-events.port.ts';
import type { HostExecPort } from '../../../domain/host/host-exec.port.ts';
import type { ProvisionStep } from '../../../domain/host/provision-plan.ts';
import type { SftpPort } from '../../../domain/host/sftp.port.ts';
import type { SshMasterPort } from '../../../domain/host/ssh-master.port.ts';
import type { SourceMaterializationPort } from '../../../domain/source/source-materialization.port.ts';
import type { SourceRegistryPort } from '../../../domain/source/source-registry.port.ts';
import type { SourceRegistryEventsPort } from '../../../domain/source/source-registry-events.port.ts';
import { HostStepError } from './provision-exec.ts';

export interface ProvisionStepContext {
  orgId: string;
  hostId: string;
  control: HostJobRunControl;
  connection: { name: string; nodeId: string | null; id: string };
  facts: HostFacts;
  plan: readonly ProvisionStep[];
  exec: HostExecPort;
  sftp: SftpPort;
  master: SshMasterPort;
  connections: HostConnectionRepositoryPort;
  hub: FleetHubPort;
  nodes: NodeRepository;
  sources: SourceRegistryPort;
  materializations: SourceMaterializationPort;
  registryEvents: SourceRegistryEventsPort;
  commands: NodeCommandQueuePort;
  events: HostEventsPort;
  fleetEvents: FleetEventsPort;
  invite: IssueInviteUseCase;
  installer: HostProvisionInstallerPort;
}

export interface ProvisionRunState {
  nodeId: string | null;
}

export async function resolveNodeId(context: ProvisionStepContext): Promise<string | null> {
  return (
    (await context.nodes.findByName(context.orgId, context.connection.name))?.id ??
    (await context.hub.listPresence(context.orgId)).find(
      (node) => node.name === context.connection.name && node.role === 'worker',
    )?.id ??
    null
  );
}

export async function failStep(
  context: ProvisionStepContext,
  stepId: string,
  message: string,
): Promise<never> {
  await context.control.setStep(stepId, 'failed', message);
  await context.control.log(message);
  throw new HostStepError(stepId, message);
}

export async function ensureMaster(context: ProvisionStepContext, stepId: string): Promise<void> {
  try {
    await context.master.close(context.orgId, context.hostId);
    await context.master.ensure(context.orgId, context.hostId);
  } catch (error) {
    await failStep(
      context,
      stepId,
      error instanceof Error && error.message.trim() !== ''
        ? error.message
        : 'The relay could not re-establish the SSH master with the tunnel.',
    );
  }
}
