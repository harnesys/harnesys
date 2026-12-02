import { posix } from 'node:path';
import { APP_VERSION } from '../../../../const.ts';
import type { RemoveFleetNodeUseCase } from '../../../application/fleet/remove-fleet-node.use-case.ts';
import {
  type FleetJobEngineInput,
  type HostJobRunControl,
  HostNotFleetNodeException,
  type HostProvisionInstallerPort,
  type UninstallEngineInput,
} from '../../../application/hosts/host-job-runner.ts';
import type { FleetEventsPort } from '../../../domain/fleet/fleet-events.port.ts';
import type { FleetHubPort } from '../../../domain/fleet/fleet-hub.port.ts';
import type { NodeRepository } from '../../../domain/fleet/node-repository.port.ts';
import type { HostConnectionRepositoryPort } from '../../../domain/host/host-connection-repository.port.ts';
import type { HostEventsPort } from '../../../domain/host/host-events.port.ts';
import type { HostExecPort } from '../../../domain/host/host-exec.port.ts';
import { hostDataHome } from '../../../domain/host/service-units.ts';
import type { SftpPort } from '../../../domain/host/sftp.port.ts';
import type { SshMasterPort } from '../../../domain/host/ssh-master.port.ts';
import {
  binariesScript,
  dataHomeScript,
  fleetEnv,
  prefixFor,
  runServiceScript,
  unitFor,
} from './fleet-unit.ts';
import {
  beginStep,
  finishStep,
  HostStepError,
  runStepCommand,
  skipStep,
  stepIsDone,
  waitForPeer,
} from './provision-exec.ts';
import { uploadReleaseAssets } from './release-upload.ts';

const INSTALL_TIMEOUT_MS = 10 * 60_000;
const AWAIT_NODE_TIMEOUT_MS = 90_000;

export interface FleetLifecycleDeps {
  exec: HostExecPort;
  sftp: SftpPort;
  master: SshMasterPort;
  connections: HostConnectionRepositoryPort;
  hub: FleetHubPort;
  fleetEvents: FleetEventsPort;
  nodes: NodeRepository;
  events: HostEventsPort;
  installer: HostProvisionInstallerPort;
  removeNode: RemoveFleetNodeUseCase;
}

export async function runUpdateJob(
  input: FleetJobEngineInput,
  deps: FleetLifecycleDeps,
): Promise<void> {
  const fleet = input.connection.fleet;
  const facts = input.connection.facts;
  if (fleet === null) {
    throw new HostNotFleetNodeException(input.connection.id);
  }
  if (facts === null) {
    throw new HostStepError(
      'install',
      'The host facts are unknown; run the doctor before updating.',
    );
  }
  const home = facts.home;
  if (!stepIsDone(input.control, 'install')) {
    await beginStep(input.control, 'install', 'Install the relay version');
    const env: Record<string, string> = {
      ...fleetEnv(home),
      HARNESYS_VERSION: APP_VERSION,
      HARNESYS_PREFIX: fleet.installPrefix,
    };
    if (fleet.downloadMode === 'upload') {
      const localDir = posix.join(hostDataHome(home), 'install');
      env.HARNESYS_LOCAL_DIR = localDir;
      try {
        const files = await uploadReleaseAssets({
          orgId: input.orgId,
          hostId: input.hostId,
          sftp: deps.sftp,
          version: APP_VERSION,
          facts,
          localDir,
          log: async (line) => {
            await input.control.log(line);
          },
        });
        await input.control.log(`Uploaded ${files.length} release files to ${localDir}.`);
      } catch (error) {
        await failStep(
          input.control,
          'install',
          error instanceof Error && error.message.trim() !== ''
            ? error.message
            : 'The release assets could not be uploaded.',
        );
      }
    }
    const command = deps.installer.installer({ env, flags: ['--no-path-hint'] });
    await runStepCommand({
      orgId: input.orgId,
      hostId: input.hostId,
      stepId: 'install',
      label: 'Install the relay version',
      control: input.control,
      exec: deps.exec,
      command: { argv: command.argv, stdin: command.stdin, timeoutMs: INSTALL_TIMEOUT_MS },
    });
    await finishStep(input.control, 'install', `Installed ${APP_VERSION}.`);
  }
  if (!stepIsDone(input.control, 'service')) {
    await restartService(input, deps, 'service', 'Restart the worker service');
  }
  if (!stepIsDone(input.control, 'await-node')) {
    await beginStep(input.control, 'await-node', 'Wait for the node to come online');
    const nodeId = await waitForPeer({
      orgId: input.orgId,
      nodeId: input.connection.nodeId,
      resolveNodeId: async () => input.connection.nodeId,
      hub: deps.hub,
      events: deps.fleetEvents,
      timeoutMs: AWAIT_NODE_TIMEOUT_MS,
    }).catch(async (error: unknown) => {
      await failStep(
        input.control,
        'await-node',
        error instanceof Error ? error.message : 'The node did not reconnect.',
      );
    });
    await finishStep(input.control, 'await-node', `Node ${nodeId} is online.`);
  }
  await deps.connections.setFleet(input.orgId, input.hostId, {
    ...fleet,
    installedVersion: APP_VERSION,
  });
  deps.events.emitHostsChanged(input.orgId);
}

export async function runRestartJob(
  input: FleetJobEngineInput,
  deps: FleetLifecycleDeps,
): Promise<void> {
  if (input.connection.fleet === null) {
    throw new HostNotFleetNodeException(input.connection.id);
  }
  if (stepIsDone(input.control, 'restart')) {
    return;
  }
  await restartService(input, deps, 'restart', 'Restart the worker service');
}

export async function runUninstallJob(
  input: UninstallEngineInput,
  deps: FleetLifecycleDeps,
): Promise<void> {
  const home = input.connection.facts?.home;
  if (home === undefined) {
    throw new HostStepError(
      'binaries',
      'The host facts are unknown; run the doctor before uninstalling.',
    );
  }
  await removeServiceStep(input, deps, home);
  await removeBinariesStep(input, deps, home);
  await removeDataStep(input, deps, home);
  await dropTunnelStep(input, deps);
  await removeLinkedNode(input, deps);
  deps.events.emitHostsChanged(input.orgId);
}

async function removeServiceStep(
  input: UninstallEngineInput,
  deps: FleetLifecycleDeps,
  home: string,
): Promise<void> {
  if (stepIsDone(input.control, 'service')) {
    return;
  }
  const unit = unitFor(input.connection, home);
  if (unit === null || unit.manager === 'manual' || unit.removeScript === undefined) {
    await input.control.setStep('service', 'skipped', 'No installed service unit was recorded.');
    await input.control.log('No installed service unit was recorded.');
    return;
  }
  await beginStep(input.control, 'service', 'Stop and remove the worker service');
  await runServiceScript({
    orgId: input.orgId,
    hostId: input.hostId,
    stepId: 'service',
    label: 'Stop and remove the worker service',
    control: input.control,
    exec: deps.exec,
    script: unit.removeScript,
    allowSudoRetry: unit.manager === 'systemd-system',
  });
  await finishStep(input.control, 'service', 'The worker service is removed.');
}

async function removeBinariesStep(
  input: UninstallEngineInput,
  deps: FleetLifecycleDeps,
  home: string,
): Promise<void> {
  if (stepIsDone(input.control, 'binaries')) {
    return;
  }
  await beginStep(input.control, 'binaries', 'Remove the worker binaries');
  const prefix = prefixFor(input.connection, home);
  let script = '';
  try {
    script = binariesScript(prefix);
  } catch (error) {
    await failStep(
      input.control,
      'binaries',
      error instanceof Error && error.message.trim() !== ''
        ? error.message
        : 'Refusing to remove files from an unsafe path.',
    );
  }
  await runStepCommand({
    orgId: input.orgId,
    hostId: input.hostId,
    stepId: 'binaries',
    label: 'Remove the worker binaries',
    control: input.control,
    exec: deps.exec,
    command: { script, timeoutMs: 60_000 },
  });
  await finishStep(input.control, 'binaries', `Removed the binaries from ${prefix}.`);
}

async function removeDataStep(
  input: UninstallEngineInput,
  deps: FleetLifecycleDeps,
  home: string,
): Promise<void> {
  if (
    !input.removeData ||
    stepIsDone(input.control, 'data') ||
    !input.control.steps().some((step) => step.id === 'data')
  ) {
    return;
  }
  await beginStep(input.control, 'data', 'Remove the worker data home');
  await runStepCommand({
    orgId: input.orgId,
    hostId: input.hostId,
    stepId: 'data',
    label: 'Remove the worker data home',
    control: input.control,
    exec: deps.exec,
    command: { script: dataHomeScript(home), timeoutMs: 60_000 },
  });
  await finishStep(input.control, 'data', `Removed ${hostDataHome(home)}.`);
}

async function dropTunnelStep(
  input: UninstallEngineInput,
  deps: FleetLifecycleDeps,
): Promise<void> {
  if (stepIsDone(input.control, 'tunnel')) {
    return;
  }
  await beginStep(input.control, 'tunnel', 'Drop the relay tunnel');
  await deps.connections.setFleet(input.orgId, input.hostId, null);
  deps.events.emitHostsChanged(input.orgId);
  await deps.master.close(input.orgId, input.hostId).catch(() => undefined);
  await finishStep(input.control, 'tunnel', 'The tunnel is closed.');
}

async function restartService(
  input: FleetJobEngineInput,
  deps: FleetLifecycleDeps,
  stepId: string,
  label: string,
): Promise<void> {
  const home = input.connection.facts?.home;
  if (home === undefined) {
    throw new HostStepError(stepId, 'The host facts are unknown; run the doctor first.');
  }
  const unit = unitFor(input.connection, home);
  if (unit === null) {
    throw new HostNotFleetNodeException(input.connection.id);
  }
  if (unit.manager === 'manual') {
    await input.control.setStep(stepId, 'done', 'Manual service mode.');
    await input.control.log(`Restart the worker manually:\n${unit.content}`);
    return;
  }
  await beginStep(input.control, stepId, label);
  await runServiceScript({
    orgId: input.orgId,
    hostId: input.hostId,
    stepId,
    label,
    control: input.control,
    exec: deps.exec,
    script: unit.restartScript,
    allowSudoRetry: unit.manager === 'systemd-system',
  });
  await finishStep(input.control, stepId, 'The worker service is running.');
}

async function removeLinkedNode(
  input: UninstallEngineInput,
  deps: FleetLifecycleDeps,
): Promise<void> {
  if (stepIsDone(input.control, 'node')) {
    return;
  }
  const nodeId = input.connection.nodeId;
  if (nodeId === null) {
    await skipStep(input.control, 'node', 'The host has no linked fleet node.');
    return;
  }
  await beginStep(input.control, 'node', 'Remove the fleet node');
  const node = await deps.nodes.findById(input.orgId, nodeId);
  if (node !== null) {
    await deps.removeNode.execute({
      principal: input.principal,
      orgId: input.orgId,
      nodeId,
    });
  }
  await deps.connections.setNodeId(input.orgId, input.hostId, null);
  await finishStep(
    input.control,
    'node',
    node === null ? 'The fleet node was already removed.' : `Removed node ${nodeId}.`,
  );
}

async function failStep(
  control: HostJobRunControl,
  stepId: string,
  message: string,
): Promise<never> {
  await control.setStep(stepId, 'failed', message);
  await control.log(message);
  throw new HostStepError(stepId, message);
}
