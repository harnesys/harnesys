import { rm } from 'node:fs/promises';
import type { Logger } from '@harnesys/brix';
import { MachineConfigPort } from '../../domain/machine/machine-config.port.ts';
import { WorkspaceContainerPort } from '../../domain/process-runtime/workspace-container.port.ts';
import { RepositoryWorktreePort } from '../../domain/source/repository-worktree.port.ts';
import type { WorktreeGitObservation } from '../../domain/source/repository-worktree.ts';
import { SourceDriverPort } from '../../domain/source/source-driver.port.ts';
import { SourceMaterializationPort } from '../../domain/source/source-materialization.port.ts';
import { startOperationHeartbeat } from './worker-dialer.materialize.ts';
import type { DialerSession } from './worker-dialer.session.ts';
import {
  emitSwitchResult,
  emitWorktreeResult,
  sendFrame,
} from './worker-dialer.worktree-frames.ts';

export interface WorkerWorktreeDeps {
  machineConfig: MachineConfigPort;
  driver: SourceDriverPort;
  containers: WorkspaceContainerPort;
  materializations: SourceMaterializationPort;
  worktrees: RepositoryWorktreePort;
  log: Logger;
}

export async function runSourceWorktreeCreate(
  deps: WorkerWorktreeDeps,
  session: DialerSession,
  command: {
    operationId: string;
    sourceId: string;
    worktreeId: string;
    repoPath: string;
    worktreePath: string;
    branch: string;
    createBranch: boolean;
    from?: string;
  },
): Promise<void> {
  if (!command.repoPath.startsWith('/') || !command.worktreePath.startsWith('/')) {
    emitWorktreeResult(session, {
      worktreeId: command.worktreeId,
      operationId: command.operationId,
      sourceId: command.sourceId,
      hostId: deps.machineConfig.get().id,
      result: 'failed',
      errorCode: 'SOURCE_PATH_REQUIRED',
    });
    return;
  }
  const stopHeartbeat = startOperationHeartbeat(session, command.operationId);
  try {
    const created = await deps.driver.createStandaloneWorktree({
      repoPath: command.repoPath,
      worktreePath: command.worktreePath,
      branch: command.branch,
      createBranch: command.createBranch,
      from: command.from,
    });
    emitWorktreeResult(session, {
      worktreeId: command.worktreeId,
      operationId: command.operationId,
      sourceId: command.sourceId,
      hostId: deps.machineConfig.get().id,
      result: 'ready',
      worktreePath: created.path,
      isPrimary: false,
      layoutVersion: 2,
      branch: created.branch,
      baseCommit: created.baseCommit,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    emitWorktreeResult(session, {
      worktreeId: command.worktreeId,
      operationId: command.operationId,
      sourceId: command.sourceId,
      hostId: deps.machineConfig.get().id,
      result: 'failed',
      errorCode: worktreeCreateErrorCode(message),
      message,
    });
  } finally {
    stopHeartbeat();
  }
}

function worktreeCreateErrorCode(message: string): string {
  if (message.includes('already checked out') || message.includes('branch already exists')) {
    return 'BRANCH_IN_USE';
  }
  return 'SOURCE_NOT_READY';
}

export async function runSourceWorktreeRemove(
  deps: WorkerWorktreeDeps,
  session: DialerSession,
  command: {
    operationId: string;
    sourceId: string;
    worktreeId: string;
    repoPath: string;
    worktreePath: string;
  },
): Promise<void> {
  if (!command.repoPath.startsWith('/') || !command.worktreePath.startsWith('/')) {
    emitWorktreeResult(session, {
      worktreeId: command.worktreeId,
      operationId: command.operationId,
      sourceId: command.sourceId,
      hostId: deps.machineConfig.get().id,
      result: 'failed',
      errorCode: 'SOURCE_PATH_REQUIRED',
    });
    return;
  }
  try {
    await deps.driver.removeStandaloneWorktree({
      repoPath: command.repoPath,
      worktreePath: command.worktreePath,
    });
    await releaseWorkspaceContainer(deps, session.identity.orgId, `worktree:${command.worktreeId}`);
    emitWorktreeResult(session, {
      worktreeId: command.worktreeId,
      operationId: command.operationId,
      sourceId: command.sourceId,
      hostId: deps.machineConfig.get().id,
      result: 'removed',
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    emitWorktreeResult(session, {
      worktreeId: command.worktreeId,
      operationId: command.operationId,
      sourceId: command.sourceId,
      hostId: deps.machineConfig.get().id,
      result: 'failed',
      errorCode: 'WORKTREE_NOT_CLEAN',
      message,
    });
  }
}

export async function runSourceSwitchBranch(
  deps: WorkerWorktreeDeps,
  session: DialerSession,
  command: {
    operationId: string;
    repoPath: string;
    worktreePath: string;
    branch: string;
    createFrom?: string;
  },
): Promise<void> {
  const hostId = deps.machineConfig.get().id;
  if (!command.repoPath.startsWith('/') || !command.worktreePath.startsWith('/')) {
    emitSwitchResult(session, hostId, {
      operationId: command.operationId,
      worktreePath: command.worktreePath,
      errorCode: 'SOURCE_PATH_REQUIRED',
    });
    return;
  }
  const stopHeartbeat = startOperationHeartbeat(session, command.operationId);
  try {
    const result = await deps.driver.switchBranch({
      repoPath: command.repoPath,
      worktreePath: command.worktreePath,
      branch: command.branch,
      ...(command.createFrom === undefined ? {} : { createFrom: command.createFrom }),
    });
    emitSwitchResult(session, hostId, {
      operationId: command.operationId,
      worktreePath: command.worktreePath,
      branch: result.branch,
      head: result.head,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    emitSwitchResult(session, hostId, {
      operationId: command.operationId,
      worktreePath: command.worktreePath,
      errorCode: switchErrorCode(message),
      message,
    });
  } finally {
    stopHeartbeat();
  }
}

function switchErrorCode(message: string): string {
  if (message.includes('tracked changes')) {
    return 'WORKTREE_DIRTY';
  }
  if (message.includes('already checked out')) {
    return 'BRANCH_IN_USE';
  }
  if (message.includes('Branch not found') || message.includes('branch not found')) {
    return 'BRANCH_NOT_FOUND';
  }
  if (message.includes('would be overwritten')) {
    return 'WORKTREE_SWITCH_CONFLICT';
  }
  return 'SOURCE_SWITCH_FAILED';
}

export async function runSourceRepoState(
  deps: WorkerWorktreeDeps,
  session: DialerSession,
  command: { operationId: string; repoPath: string; worktreePath?: string },
): Promise<void> {
  const hostId = deps.machineConfig.get().id;
  try {
    const branches = await deps.driver.listCheckedOutBranches(command.repoPath);
    let worktree: WorktreeGitObservation | null = null;
    if (command.worktreePath) {
      worktree = await deps.driver.observeWorktree(command.worktreePath);
    }
    sendFrame(session, {
      kind: 'SOURCE_REPO_STATE',
      operationId: command.operationId,
      hostId,
      repoPath: command.repoPath,
      worktreePath: command.worktreePath ?? null,
      branches,
      worktree,
    });
  } catch (err) {
    sendFrame(session, {
      kind: 'SOURCE_REPO_STATE',
      operationId: command.operationId,
      hostId,
      repoPath: command.repoPath,
      worktreePath: command.worktreePath ?? null,
      errorCode: err instanceof Error ? err.message.slice(0, 200) : 'repo_state_failed',
    });
  }
}

export async function runSourceRemove(
  deps: WorkerWorktreeDeps,
  session: DialerSession,
  command: { operationId: string; paths: string[]; deleteFiles: boolean },
): Promise<void> {
  const orgId = session.identity.orgId;
  const hostId = deps.machineConfig.get().id;
  const paths = command.paths.filter((path) => path.startsWith('/'));
  try {
    const rows = await deps.materializations.listForHost(orgId, hostId);
    const affected = rows.filter((row) => row.localPath !== null && paths.includes(row.localPath));
    for (const row of affected) {
      await deps.materializations.removeForSource(orgId, row.sourceId);
      await releaseWorkspaceContainer(deps, orgId, `source:${row.sourceId}@${hostId}`);
    }
    const worktreeRows = await deps.worktrees.listForOrgHost(orgId, hostId);
    for (const row of worktreeRows) {
      if (!paths.includes(row.path)) {
        continue;
      }
      await deps.worktrees.remove(orgId, row.id);
      await releaseWorkspaceContainer(deps, orgId, `worktree:${row.id}`);
    }
    if (command.deleteFiles) {
      for (const path of paths) {
        await rm(path, { recursive: true, force: true });
      }
    }
    sendFrame(session, {
      kind: 'SOURCE_REMOVE_ACK',
      operationId: command.operationId,
      hostId,
      removed: paths,
    });
  } catch (err) {
    sendFrame(session, {
      kind: 'SOURCE_REMOVE_ACK',
      operationId: command.operationId,
      hostId,
      errorCode: err instanceof Error ? err.message.slice(0, 200) : 'source_remove_failed',
    });
  }
}

async function releaseWorkspaceContainer(
  deps: WorkerWorktreeDeps,
  orgId: string,
  workspaceKey: string,
): Promise<void> {
  try {
    await deps.containers.release(orgId, workspaceKey);
  } catch (err) {
    deps.log.warn(
      { orgId, workspaceKey, err: err instanceof Error ? err.message : String(err) },
      'workspace container release failed',
    );
  }
}

export { runSourceRelocate } from './worker-dialer.worktree-relocate.ts';
