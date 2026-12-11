import type { SourceSnapshot } from '@harnesys/contracts';
import type { MaterializationRecord } from '../../domain/source/source-materialization.port.ts';
import { sourcePathKey } from '../../domain/source/source-path.ts';
import { hasGitVcs, sourceHostAvailability } from '../../domain/source/vcs-capability.ts';
import { sanitizeGitText } from '../source/drivers/git/git-run.ts';
import { resolveFleetSecretByOperation } from './fleet-secret-resolver.ts';
import type { SourceCommand, WorkerMaterializeDeps } from './worker-dialer.materialize.ts';
import { runSourceMaterialize, startOperationHeartbeat } from './worker-dialer.materialize.ts';
import {
  emitMaterialization,
  emitMaterializationFailure,
} from './worker-dialer.materialize-frames.ts';
import type { DialerSession } from './worker-dialer.session.ts';

export async function runSourceRefresh(
  deps: WorkerMaterializeDeps,
  session: DialerSession,
  command: SourceCommand,
): Promise<void> {
  const snapshot = await deps.replica.get(session.identity.orgId);
  const source = snapshot?.sources.find((item) => item.id === command.sourceId);
  const hostId = deps.machineConfig.get().id;
  const failRevision = command.projectionRevision + 1;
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
  const existing = await deps.materializations.find(
    session.identity.orgId,
    command.sourceId,
    hostId,
  );
  if (existing?.state !== 'ready') {
    await runSourceMaterialize(deps, session, command);
    return;
  }
  const repoPath = command.repoPath?.trim() ?? '';
  const worktreePath = command.worktreePath?.trim() ?? '';
  if (!repoPath.startsWith('/') || !worktreePath.startsWith('/')) {
    emitMaterializationFailure(session, {
      command,
      hostId,
      revision: failRevision,
      localPath: existing.localPath,
      pathKey: existing.pathKey,
      lastErrorCode: 'SOURCE_PATH_REQUIRED',
    });
    return;
  }
  await performRefresh({
    deps,
    session,
    command,
    source,
    existing,
    hostId,
    repoPath,
    worktreePath,
    failRevision,
  });
}

interface RefreshParams {
  deps: WorkerMaterializeDeps;
  session: DialerSession;
  command: SourceCommand;
  source: SourceSnapshot;
  existing: MaterializationRecord;
  hostId: string;
  repoPath: string;
  worktreePath: string;
  failRevision: number;
}

async function performRefresh(params: RefreshParams): Promise<void> {
  const { deps, session, command, source, existing, hostId, repoPath, worktreePath, failRevision } =
    params;
  const stopHeartbeat = startOperationHeartbeat(session, command.operationId);
  try {
    const branch = source.vcs?.defaultBranch?.trim() || 'main';
    if (source.vcs?.credRef) {
      await resolveFleetSecretByOperation({
        relayUrl: session.identity.relayUrl,
        orgId: session.identity.orgId,
        token: session.identity.token,
        operationId: command.operationId,
        names: [source.vcs.credRef],
      });
    }
    await deps.driver.refresh({ repoPath, worktreePath, branch });
    const observed = await deps.driver.observeWorktree(worktreePath);
    const revision = Math.max(existing.revision + 1, failRevision);
    const localPath = existing.localPath ?? repoPath;
    const pathKey = existing.pathKey ?? sourcePathKey(repoPath);
    await deps.materializations.upsert({
      orgId: session.identity.orgId,
      sourceId: command.sourceId,
      hostId,
      origin: existing.origin,
      localPath,
      pathKey,
      layoutVersion: 2,
      operationId: command.operationId,
      state: 'ready',
      revision,
      updatedAt: new Date().toISOString(),
      lastError: null,
      lastConflictPaths: existing.lastConflictPaths,
      refreshRequired: false,
    });
    emitMaterialization(session, {
      sourceId: command.sourceId,
      hostId,
      revision,
      state: 'ready',
      localPath,
      pathKey,
      layoutVersion: 2,
      activeBranch: observed.branch,
      baseCommit: observed.head,
      operationId: command.operationId,
    });
  } catch (err) {
    const revision = Math.max(existing.revision + 1, failRevision);
    const errorCode =
      err instanceof Error ? sanitizeGitText(err.message).slice(0, 200) : 'refresh_failed';
    emitMaterializationFailure(session, {
      command,
      hostId,
      revision,
      localPath: existing.localPath,
      pathKey: existing.pathKey,
      lastErrorCode: errorCode,
    });
  } finally {
    stopHeartbeat();
  }
}
