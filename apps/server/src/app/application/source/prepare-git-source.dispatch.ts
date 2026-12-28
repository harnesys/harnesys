import { HostOfflineException } from '../../domain/content/content.error.ts';
import type { FleetHubPort } from '../../domain/fleet/fleet-hub.port.ts';
import type { NodeCommandQueuePort } from '../../domain/fleet/node-command-queue.port.ts';
import type { OrgConfigRevisionPort } from '../../domain/fleet/org-config-revision.port.ts';
import type { WorkerCommand } from '../../domain/fleet/worker-command.ts';
import type { SourceDestinationPort } from '../../domain/source/source-destination.port.ts';
import type { SourceOperationGrantPort } from '../../domain/source/source-operation-grant.port.ts';
import { safeFolderName } from '../../domain/source/source-path.ts';
import type { SourceRecord } from '../../domain/source/source-registry.port.ts';
import type {
  PrepareGitSourceInput,
  PrepareGitSourceResult,
} from './prepare-git-source.use-case.ts';
import { SOURCE_OPERATION_GRANT_TTL_MS } from './source-credentials.ts';

export async function resolvePrepareTarget(params: {
  destinations: SourceDestinationPort;
  input: PrepareGitSourceInput;
  row: SourceRecord;
  existing: { localPath: string | null } | null;
  projection: { localPath: string | null } | null;
}): Promise<string> {
  const requested =
    params.input.destinationPath?.trim() ||
    params.existing?.localPath ||
    params.projection?.localPath;
  if (requested) {
    return requested;
  }
  return await params.destinations.defaultPath({
    orgId: params.input.orgId,
    hostId: params.input.hostId,
    folderName: safeFolderName(params.row.name),
  });
}

export async function dispatchRemotePrepare(params: {
  row: SourceRecord;
  input: PrepareGitSourceInput;
  target: string;
  operationId: string;
  nextRevision: number;
  grants: SourceOperationGrantPort;
  revisions: OrgConfigRevisionPort;
  commands: NodeCommandQueuePort;
  hub: FleetHubPort;
}): Promise<PrepareGitSourceResult> {
  if (!params.hub.hasPeer(params.input.orgId, params.input.hostId)) {
    throw new HostOfflineException(params.input.hostId);
  }
  if (params.row.vcs?.credRef) {
    await params.grants.create({
      operationId: params.operationId,
      orgId: params.input.orgId,
      nodeId: params.input.hostId,
      sourceId: params.input.sourceId,
      credRef: params.row.vcs.credRef,
      expiresAt: new Date(Date.now() + SOURCE_OPERATION_GRANT_TTL_MS).toISOString(),
    });
  }
  const sourceRevision = (await params.revisions.get(params.input.orgId)).revision;
  const command: WorkerCommand = {
    type: 'SOURCE_MATERIALIZE',
    operationId: params.operationId,
    sourceId: params.input.sourceId,
    sourceRevision,
    projectionRevision: params.nextRevision,
    sourcePath: params.target,
    destinationPath: params.target,
    ...(params.row.vcs?.defaultBranch ? { branch: params.row.vcs.defaultBranch } : {}),
    ...(params.row.vcs?.credRef ? { credential: params.row.vcs.credRef } : {}),
  };
  await params.commands.enqueue(params.input.orgId, params.input.hostId, command);
  await params.hub.routeCommand(params.input.orgId, params.input.hostId, command);
  return {
    sourceId: params.input.sourceId,
    hostId: params.input.hostId,
    operationId: params.operationId,
    state: 'materializing',
    worktreeId: null,
    path: params.target,
  };
}
