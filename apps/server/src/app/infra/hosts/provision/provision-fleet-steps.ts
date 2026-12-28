import { randomUUID } from 'node:crypto';
import { posix } from 'node:path';
import type { PairBody } from '@harnesys/contracts';
import { PAIR_TOKEN_HEADER } from '../../../application/fleet/pair-bootstrap-token.service.ts';
import type { WorkerCommand } from '../../../domain/fleet/worker-command.ts';
import type {
  ConfigureStep,
  LinkStep,
  MigrateSourcesStep,
  PairStep,
  ProvisionStep,
  TunnelStep,
} from '../../../domain/host/provision-plan.ts';
import { hostDataHome } from '../../../domain/host/service-units.ts';
import { sourcePathKey } from '../../../domain/source/source-path.ts';
import {
  ensureMaster,
  failStep,
  type ProvisionRunState,
  type ProvisionStepContext,
  resolveNodeId,
} from './provision-context.ts';
import { beginStep, finishStep, runStepCommand, skipStep, waitForPeer } from './provision-exec.ts';

const PAIR_TIMEOUT_MS = 60_000;
const PAIR_TOKEN_READ_TIMEOUT_MS = 15_000;
const INVITE_TTL_MIN = 15;
const PAIR_TOKEN_PATTERN = /^[A-Za-z0-9._-]+$/;

export async function runTunnel(step: TunnelStep, context: ProvisionStepContext): Promise<void> {
  const link = context.plan.find((candidate): candidate is LinkStep => candidate.kind === 'link');
  if (link === undefined) {
    return await failStep(
      context,
      step.id,
      'The plan has no link step to carry the fleet configuration.',
    );
  }
  await beginStep(context.control, step.id, step.label);
  const fleet = { ...link.fleet, connectivity: 'tunnel' as const, tunnelPort: step.tunnelPort };
  await context.connections.setFleet(context.orgId, context.hostId, fleet);
  context.events.emitHostsChanged(context.orgId);
  await ensureMaster(context, step.id);
  await finishStep(
    context.control,
    step.id,
    `The relay opened a reverse tunnel on port ${step.tunnelPort}.`,
  );
}

export async function runPair(
  step: PairStep,
  context: ProvisionStepContext,
  state: ProvisionRunState,
): Promise<void> {
  await beginStep(context.control, step.id, step.label);
  const invite = await context.invite.execute({
    orgId: context.orgId,
    nodeName: context.connection.name,
    ttlMin: INVITE_TTL_MIN,
  });
  const body: PairBody = {
    relayUrl: step.relayUrl,
    inviteCode: invite.code,
    nodeName: context.connection.name,
    orgId: context.orgId,
  };
  const pairToken = await readRemotePairToken(step, context);
  const result = await runStepCommand({
    orgId: context.orgId,
    hostId: context.hostId,
    stepId: step.id,
    label: step.label,
    control: context.control,
    exec: context.exec,
    command: {
      argv: [
        'curl',
        '-fsS',
        '-X',
        'POST',
        step.endpoint,
        '-H',
        'content-type: application/json',
        '-H',
        `${PAIR_TOKEN_HEADER}: ${pairToken}`,
        '--data',
        '@-',
      ],
      stdin: JSON.stringify(body),
      timeoutMs: PAIR_TIMEOUT_MS,
    },
    logStdout: false,
  });
  state.nodeId = nodeIdOf(result.stdout) ?? state.nodeId;
  await finishStep(context.control, step.id, 'The worker accepted the one-time invite.');
}

export async function runAwaitNode(
  step: Extract<ProvisionStep, { kind: 'await-node' }>,
  context: ProvisionStepContext,
  state: ProvisionRunState,
): Promise<void> {
  await beginStep(context.control, step.id, step.label);
  try {
    state.nodeId = await waitForPeer({
      orgId: context.orgId,
      nodeId: state.nodeId,
      resolveNodeId: () => resolveNodeId(context),
      hub: context.hub,
      events: context.fleetEvents,
      timeoutMs: step.timeoutMs,
    });
  } catch (error) {
    await failStep(
      context,
      step.id,
      error instanceof Error ? error.message : 'The node did not connect.',
    );
  }
  await finishStep(context.control, step.id, `Node ${state.nodeId} is online.`);
}

export async function runLink(
  step: LinkStep,
  context: ProvisionStepContext,
  state: ProvisionRunState,
): Promise<void> {
  await beginStep(context.control, step.id, step.label);
  const nodeId = state.nodeId;
  if (nodeId === null) {
    return await failStep(
      context,
      step.id,
      'The fleet node id is unknown; the pair step did not resolve it.',
    );
  }
  await context.connections.setNodeId(context.orgId, context.hostId, nodeId);
  await context.connections.setFleet(context.orgId, context.hostId, step.fleet);
  context.events.emitHostsChanged(context.orgId);
  await finishStep(context.control, step.id, `Linked the host to node ${nodeId}.`);
}

export async function runMigrateSources(
  step: MigrateSourcesStep,
  context: ProvisionStepContext,
  state: ProvisionRunState,
): Promise<void> {
  const nodeId = state.nodeId;
  if (nodeId === null) {
    return await failStep(
      context,
      step.id,
      'The fleet node id is unknown; sources cannot be migrated.',
    );
  }
  const sources = (await context.sources.list(context.orgId)).filter(
    (source) =>
      source.distribution.kind === 'ssh' && source.distribution.connectionId === context.hostId,
  );
  if (sources.length === 0) {
    await skipStep(context.control, step.id, 'No SSH sources are attached to this host.');
    return;
  }
  await beginStep(context.control, step.id, step.label);
  for (const source of sources) {
    if (source.distribution.kind !== 'ssh') {
      continue;
    }
    const remotePath = source.distribution.remotePath;
    const now = new Date().toISOString();
    await context.sources.updateDistribution(context.orgId, source.id, {
      kind: 'host-bound',
      hostId: nodeId,
    });
    const operationId = randomUUID();
    const pathKey = sourcePathKey(remotePath);
    await context.materializations.upsert({
      orgId: context.orgId,
      sourceId: source.id,
      hostId: nodeId,
      origin: 'attached',
      localPath: remotePath,
      pathKey,
      layoutVersion: 2,
      operationId,
      state: 'materializing',
      revision: 1,
      updatedAt: now,
    });
    await context.materializations.upsertProjection({
      orgId: context.orgId,
      sourceId: source.id,
      hostId: nodeId,
      state: 'materializing',
      localPath: remotePath,
      pathKey,
      layoutVersion: 2,
      operationId,
      revision: 1,
      lastConfirmedAt: now,
      lastErrorCode: null,
      lastConflictPaths: [],
      refreshRequired: false,
    });
    const command: WorkerCommand = {
      type: 'SOURCE_ATTACH',
      operationId,
      sourceId: source.id,
      localPath: remotePath,
      pathKey,
      layoutVersion: 2,
      branch: null,
      baseCommit: null,
      revision: 1,
    };
    await context.commands.enqueue(context.orgId, nodeId, command);
    if (context.hub.hasPeer(context.orgId, nodeId)) {
      await context.hub.routeCommand(context.orgId, nodeId, command);
    }
    context.registryEvents.emit({ orgId: context.orgId, sourceId: source.id });
  }
  await finishStep(
    context.control,
    step.id,
    `Moved ${sources.length} SSH source${sources.length === 1 ? '' : 's'} to node ${nodeId}.`,
  );
}

function remoteDataHomeOf(context: ProvisionStepContext): string {
  const configure = context.plan.find(
    (candidate): candidate is ConfigureStep => candidate.kind === 'configure',
  );
  return configure?.dataHome ?? hostDataHome(context.facts.home);
}

async function readRemotePairToken(step: PairStep, context: ProvisionStepContext): Promise<string> {
  const tokenPath = posix.join(remoteDataHomeOf(context), 'run', 'pair.token');
  const script = [
    'i=0',
    'while [ ! -s "$1" ] && [ "$i" -lt 20 ]; do',
    '  sleep 0.5',
    '  i=$((i + 1))',
    'done',
    'cat -- "$1"',
  ].join('\n');
  const result = await context.exec.run(context.orgId, context.hostId, {
    argv: ['/bin/sh', '-c', script, '_', tokenPath],
    timeoutMs: PAIR_TOKEN_READ_TIMEOUT_MS,
  });
  const token = result.stdout.trim();
  if (result.code !== 0 || !PAIR_TOKEN_PATTERN.test(token)) {
    return await failStep(
      context,
      step.id,
      `Could not read the worker pair bootstrap token from ${tokenPath}.`,
    );
  }
  return token;
}

function nodeIdOf(stdout: string): string | null {
  try {
    const parsed: unknown = JSON.parse(stdout);
    if (parsed !== null && typeof parsed === 'object' && 'nodeId' in parsed) {
      const value = parsed.nodeId;
      return typeof value === 'string' && value !== '' ? value : null;
    }
  } catch {}
  return null;
}
