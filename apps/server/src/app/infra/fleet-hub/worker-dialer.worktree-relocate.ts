import { cp, rename, rm, stat } from 'node:fs/promises';
import { sourcePathKey } from '../../domain/source/source-path.ts';
import { startOperationHeartbeat } from './worker-dialer.materialize.ts';
import type { DialerSession } from './worker-dialer.session.ts';
import type { WorkerWorktreeDeps } from './worker-dialer.worktree.ts';
import { sendFrame } from './worker-dialer.worktree-frames.ts';

export async function runSourceRelocate(
  deps: WorkerWorktreeDeps,
  session: DialerSession,
  command: {
    operationId: string;
    mode: 'move' | 'adopt';
    oldPath: string;
    newPath: string;
    worktrees: Array<{ id: string; oldPath: string; newPath: string }>;
  },
): Promise<void> {
  const orgId = session.identity.orgId;
  const hostId = deps.machineConfig.get().id;
  const stopHeartbeat = startOperationHeartbeat(session, command.operationId);
  try {
    const paths = [
      { from: command.oldPath, to: command.newPath },
      ...command.worktrees.map((entry) => ({ from: entry.oldPath, to: entry.newPath })),
    ];
    for (const entry of paths) {
      if (!entry.from.startsWith('/') || !entry.to.startsWith('/')) {
        throw new Error('SOURCE_PATH_REQUIRED');
      }
    }
    for (const entry of paths) {
      if (command.mode === 'move') {
        await movePath(entry.from, entry.to);
      } else {
        await assertDirectory(entry.to);
      }
    }
    await rewriteMaterializationPath(deps, orgId, hostId, command);
    await rewriteWorktreePaths(deps, orgId, hostId, command);
    sendFrame(session, {
      kind: 'SOURCE_RELOCATE_ACK',
      operationId: command.operationId,
      hostId,
      mode: command.mode,
      oldPath: command.oldPath,
      newPath: command.newPath,
      worktrees: command.worktrees.map((entry) => ({
        id: entry.id,
        path: entry.newPath,
      })),
    });
  } catch (err) {
    sendFrame(session, {
      kind: 'SOURCE_RELOCATE_ACK',
      operationId: command.operationId,
      hostId,
      mode: command.mode,
      errorCode: err instanceof Error ? err.message.slice(0, 200) : 'source_relocate_failed',
    });
  } finally {
    stopHeartbeat();
  }
}

async function movePath(from: string, to: string): Promise<void> {
  try {
    await rename(from, to);
  } catch (err) {
    if (!isCrossDevice(err)) {
      throw err;
    }
    await cp(from, to, { recursive: true, errorOnExist: true, force: false });
    await rm(from, { recursive: true, force: true });
  }
}

function isCrossDevice(err: unknown): boolean {
  return err !== null && typeof err === 'object' && 'code' in err && err.code === 'EXDEV';
}

async function assertDirectory(path: string): Promise<void> {
  const info = await stat(path);
  if (!info.isDirectory()) {
    throw new Error(`not a directory: ${path}`);
  }
}

async function rewriteMaterializationPath(
  deps: WorkerWorktreeDeps,
  orgId: string,
  hostId: string,
  command: { operationId: string; oldPath: string; newPath: string },
): Promise<void> {
  const rows = await deps.materializations.listForHost(orgId, hostId);
  for (const row of rows) {
    if (row.localPath !== command.oldPath || row.layoutVersion < 2) {
      continue;
    }
    await deps.materializations.upsert({
      orgId,
      sourceId: row.sourceId,
      hostId,
      origin: row.origin,
      localPath: command.newPath,
      pathKey: sourcePathKey(command.newPath),
      layoutVersion: 2,
      operationId: command.operationId,
      state: row.state,
      revision: row.revision + 1,
      updatedAt: new Date().toISOString(),
      lastError: row.lastError,
      lastConflictPaths: row.lastConflictPaths,
      refreshRequired: row.refreshRequired,
    });
  }
}

async function rewriteWorktreePaths(
  deps: WorkerWorktreeDeps,
  orgId: string,
  hostId: string,
  command: {
    operationId: string;
    worktrees: Array<{ id: string; oldPath: string; newPath: string }>;
  },
): Promise<void> {
  const rows = await deps.worktrees.listForOrgHost(orgId, hostId);
  const byId = new Map(command.worktrees.map((entry) => [entry.id, entry] as const));
  for (const row of rows) {
    const entry = byId.get(row.id);
    if (!entry || row.layoutVersion < 2) {
      continue;
    }
    await deps.worktrees.upsert({
      id: row.id,
      orgId,
      sourceId: row.sourceId,
      hostId,
      branch: row.branch,
      baseCommit: row.baseCommit,
      path: entry.newPath,
      pathKey: sourcePathKey(entry.newPath),
      isPrimary: row.isPrimary,
      layoutVersion: 2,
      state: row.state,
      activeRunId: row.activeRunId,
      operationId: row.operationId,
      issueId: row.issueId,
      lastErrorCode: row.lastErrorCode,
      createdAt: row.createdAt,
      updatedAt: new Date().toISOString(),
    });
  }
}
