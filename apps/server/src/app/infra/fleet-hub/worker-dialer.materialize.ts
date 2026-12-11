import { existsSync, rmSync } from 'node:fs';
import { type SourceSnapshot } from '@harnesys/contracts';
import { materializeGitSourceOnHost } from '../../application/source/materialize-git-source.ts';
import { OrgExecutionReplicaPort } from '../../domain/fleet/org-execution-replica.port.ts';
import { MachineConfigPort } from '../../domain/machine/machine-config.port.ts';
import { SecretStorePort } from '../../domain/secret/secret-store.port.ts';
import { SOURCE_PATH_LOCK_HEARTBEAT_MS } from '../../domain/source/path-lock.ts';
import { RepositoryWorktreePort } from '../../domain/source/repository-worktree.port.ts';
import { SourceDriverPort } from '../../domain/source/source-driver.port.ts';
import { SourceMaterializationPort } from '../../domain/source/source-materialization.port.ts';
import { sourcePathKey } from '../../domain/source/source-path.ts';
import { hasGitVcs, sourceHostAvailability } from '../../domain/source/vcs-capability.ts';
import { resolveFleetSecretByOperation } from './fleet-secret-resolver.ts';
import {
  emitMaterialization,
  emitMaterializationFailure,
} from './worker-dialer.materialize-frames.ts';
import type { DialerSession } from './worker-dialer.session.ts';

export interface WorkerMaterializeDeps {
  replica: OrgExecutionReplicaPort;
  machineConfig: MachineConfigPort;
  driver: SourceDriverPort;
  materializations: SourceMaterializationPort;
  worktrees: RepositoryWorktreePort;
  secrets: SecretStorePort;
}

export interface SourceCommand {
  operationId: string;
  sourceId: string;
  sourceRevision: number;
  projectionRevision: number;
  sourcePath?: string;
  destinationPath?: string;
  repoPath?: string;
  worktreePath?: string;
  worktreeId?: string;
  branch?: string;
  secretName?: string;
}

export async function runSourceAttach(
  deps: Pick<WorkerMaterializeDeps, 'machineConfig' | 'materializations' | 'driver'>,
  session: DialerSession,
  command: {
    operationId: string;
    sourceId: string;
    localPath: string;
    pathKey: string;
    revision: number;
    branch: string | null;
    baseCommit: string | null;
  },
): Promise<void> {
  const hostId = deps.machineConfig.get().id;
  const absolutePath = command.localPath.trim();
  if (!absolutePath.startsWith('/')) {
    emitMaterializationFailure(session, {
      command,
      hostId,
      revision: command.revision,
      lastErrorCode: 'ATTACH_PATH_INVALID',
    });
    return;
  }
  if (!existsSync(absolutePath)) {
    emitMaterializationFailure(session, {
      command,
      hostId,
      revision: command.revision,
      lastErrorCode: 'ATTACH_PATH_MISSING',
    });
    return;
  }
  const pathKey = command.pathKey.trim() || sourcePathKey(absolutePath);
  const observed = await deps.driver.observeWorktree(absolutePath).catch(() => null);
  const branch = command.branch ?? observed?.branch ?? null;
  const baseCommit = command.baseCommit ?? observed?.head ?? null;
  await deps.materializations.upsert({
    orgId: session.identity.orgId,
    sourceId: command.sourceId,
    hostId,
    origin: 'attached',
    localPath: absolutePath,
    pathKey,
    layoutVersion: 2,
    operationId: command.operationId,
    state: 'ready',
    revision: command.revision,
    updatedAt: new Date().toISOString(),
    lastError: null,
  });
  emitMaterialization(session, {
    sourceId: command.sourceId,
    hostId,
    revision: command.revision,
    state: 'ready',
    localPath: absolutePath,
    pathKey,
    layoutVersion: 2,
    activeBranch: branch,
    baseCommit,
    operationId: command.operationId,
  });
}

export async function replayMaterializationStates(
  deps: WorkerMaterializeDeps,
  session: DialerSession,
): Promise<void> {
  const hostId = deps.machineConfig.get().id;
  const snapshot = await deps.replica.get(session.identity.orgId);
  if (!snapshot) {
    return;
  }
  for (const source of snapshot.sources) {
    if (!hasGitVcs(source)) {
      continue;
    }
    const mat = await deps.materializations.find(session.identity.orgId, source.id, hostId);
    if (!mat || mat.state === 'absent') {
      continue;
    }
    emitMaterialization(session, {
      sourceId: source.id,
      hostId,
      revision: mat.revision,
      state: mat.state,
      localPath: mat.localPath,
      pathKey: mat.pathKey,
      layoutVersion: mat.layoutVersion,
      activeBranch: null,
      baseCommit: null,
      ...(mat.operationId ? { operationId: mat.operationId } : {}),
      ...(mat.lastError ? { lastErrorCode: mat.lastError } : {}),
      lastConflictPaths: mat.lastConflictPaths,
      refreshRequired: mat.refreshRequired,
    });
  }
}

export async function runSourceMaterialize(
  deps: WorkerMaterializeDeps,
  session: DialerSession,
  command: SourceCommand,
): Promise<void> {
  const snapshot = await deps.replica.get(session.identity.orgId);
  const source = snapshot?.sources.find((item) => item.id === command.sourceId);
  const hostId = deps.machineConfig.get().id;
  const failRevision = command.projectionRevision + 1;
  const accepted = await deps.replica.acceptedRevision(session.identity.orgId);
  if (!snapshot || accepted === null || accepted < command.sourceRevision) {
    emitMaterializationFailure(session, {
      command,
      hostId,
      revision: failRevision,
      lastErrorCode: 'SOURCE_REVISION_MISMATCH',
    });
    return;
  }
  if (source === undefined || !hasGitVcs(source)) {
    emitMaterializationFailure(session, {
      command,
      hostId,
      revision: failRevision,
      lastErrorCode: 'SOURCE_NOT_GIT',
    });
    return;
  }
  if (!sourceHostAvailability(source, hostId).allowed) {
    emitMaterializationFailure(session, {
      command,
      hostId,
      revision: failRevision,
      lastErrorCode: 'SOURCE_NOT_ALLOWED',
    });
    return;
  }
  const sourcePath = command.sourcePath?.trim() || command.repoPath?.trim() || '';
  const destinationPath = command.destinationPath?.trim() || sourcePath;
  if (!sourcePath.startsWith('/') || !destinationPath.startsWith('/')) {
    emitMaterializationFailure(session, {
      command,
      hostId,
      revision: failRevision,
      lastErrorCode: 'SOURCE_PATH_REQUIRED',
    });
    return;
  }
  const stopHeartbeat = startOperationHeartbeat(session, command.operationId);
  try {
    await materializeCommand({
      deps,
      session,
      command,
      source,
      hostId,
      destinationPath,
      failRevision,
    });
  } finally {
    stopHeartbeat();
  }
}

interface MaterializeParams {
  deps: WorkerMaterializeDeps;
  session: DialerSession;
  command: SourceCommand;
  source: SourceSnapshot;
  hostId: string;
  destinationPath: string;
  failRevision: number;
}

async function materializeCommand(params: MaterializeParams): Promise<void> {
  const { deps, session, command, source, hostId, destinationPath, failRevision } = params;
  const credential = source.vcs?.credRef
    ? makeCredentialResolver(session, command.operationId)
    : null;
  const result = await materializeGitSourceOnHost({
    orgId: session.identity.orgId,
    sourceId: command.sourceId,
    hostId,
    sourcePath: destinationPath,
    url: source.vcs?.remoteUrl ?? '',
    branch: command.branch ?? source.vcs?.defaultBranch ?? undefined,
    operationId: command.operationId,
    driver: deps.driver,
    materializations: deps.materializations,
    worktrees: deps.worktrees,
    credRef: source.vcs?.credRef ?? undefined,
    resolveCredential: credential,
  });
  const primary =
    result.worktreeId === null
      ? null
      : await deps.worktrees.findById(session.identity.orgId, result.worktreeId);
  emitMaterialization(session, {
    sourceId: command.sourceId,
    hostId,
    revision: Math.max(result.revision, failRevision),
    state: result.state,
    localPath: result.path,
    pathKey: result.path === null ? null : sourcePathKey(result.path),
    layoutVersion: 2,
    activeBranch: primary?.branch ?? null,
    baseCommit: primary?.baseCommit ?? null,
    operationId: command.operationId,
    ...(result.errorCode === undefined ? {} : { lastErrorCode: result.errorCode }),
  });
}

function makeCredentialResolver(
  session: DialerSession,
  operationId: string,
): (credRef: string) => Promise<string | null> {
  return async (credRef) => {
    const values = await resolveFleetSecretByOperation({
      relayUrl: session.identity.relayUrl,
      orgId: session.identity.orgId,
      token: session.identity.token,
      operationId,
      names: [credRef],
    });
    return values[credRef] ?? null;
  };
}

export function runSourceCancel(
  deps: WorkerMaterializeDeps,
  session: DialerSession,
  command: { operationId: string },
): void {
  const hostId = deps.machineConfig.get().id;
  void deps.materializations
    .findByOperationId(session.identity.orgId, hostId, command.operationId)
    .then((record) => {
      if (!record?.localPath) {
        return;
      }
      const partial = `${record.localPath}.harnesys-partial-${command.operationId}`;
      rmSync(partial, { recursive: true, force: true });
    })
    .catch(() => undefined)
    .finally(() => {
      try {
        session.socket?.send(
          JSON.stringify({ kind: 'SOURCE_CANCEL_ACK', operationId: command.operationId }),
        );
      } catch {
        // ignore
      }
    });
}

export function startOperationHeartbeat(session: DialerSession, operationId: string): () => void {
  const timer = setInterval(() => {
    try {
      session.socket?.send(JSON.stringify({ kind: 'SOURCE_OPERATION_HEARTBEAT', operationId }));
    } catch {
      // ignore
    }
  }, SOURCE_PATH_LOCK_HEARTBEAT_MS);
  timer.unref?.();
  return () => clearInterval(timer);
}
