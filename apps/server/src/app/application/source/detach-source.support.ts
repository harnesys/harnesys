import type { Logger } from '@harnesys/brix';
import type { SourceWriteLeasePort } from '../../domain/fleet/source-write-lease.port.ts';
import type { IssueExecutionPort } from '../../domain/issue/issue-execution.port.ts';
import type { WorkspaceContainerPort } from '../../domain/process-runtime/workspace-container.port.ts';
import type { SourcePathLockPort } from '../../domain/source/path-lock.ts';
import type { RepositoryWorktreePort } from '../../domain/source/repository-worktree.port.ts';
import type { RepositoryWorktree } from '../../domain/source/repository-worktree.ts';
import {
  SourceOperationInProgressException,
  WorktreeBusyException,
} from '../../domain/source/source.error.ts';
import type { SourceMaterializationPort } from '../../domain/source/source-materialization.port.ts';
import { sourcePathKey } from '../../domain/source/source-path.ts';
import type { SourcePathOwnerPort } from '../../domain/source/source-path-owner.port.ts';
import type { SourceRegistryPort } from '../../domain/source/source-registry.port.ts';
import type { TerminalSessionsPort } from '../../domain/terminal/terminal-session.port.ts';
import { type HostPaths, isUnder } from './detach-source.helpers.ts';

export async function assertDetachIdle(params: {
  executions: IssueExecutionPort;
  orgId: string;
  name: string;
  locals: Array<{ state: string; updatedAt: string }>;
  worktreeRows: RepositoryWorktree[];
}): Promise<void> {
  const materializing = params.locals.find((entry) => entry.state === 'materializing');
  if (materializing) {
    throw new SourceOperationInProgressException(
      'materialize',
      params.name,
      materializing.updatedAt,
    );
  }
  const busy = params.worktreeRows.find((worktree) => worktree.activeRunId !== null);
  if (busy) {
    throw new WorktreeBusyException(busy.id, 'active run');
  }
  const worktreeIds = new Set(params.worktreeRows.map((worktree) => worktree.id));
  const busyExecution = (await params.executions.listActive(params.orgId)).find(
    (execution) => execution.worktreeId !== null && worktreeIds.has(execution.worktreeId),
  );
  if (busyExecution) {
    throw new WorktreeBusyException(
      busyExecution.worktreeId ?? busyExecution.id,
      'active issue execution',
    );
  }
}

export async function assertAllLocked(params: {
  paths: Map<string, HostPaths>;
  acquired: string[];
  name: string;
}): Promise<void> {
  for (const hostId of params.paths.keys()) {
    if (!params.acquired.includes(hostId)) {
      throw new SourceOperationInProgressException('detach', params.name, new Date().toISOString());
    }
  }
}

export function stopTerminals(
  terminals: TerminalSessionsPort,
  orgId: string,
  paths: string[],
): void {
  if (paths.length === 0) {
    return;
  }
  for (const session of terminals.listAll(orgId)) {
    if (!paths.some((path) => isUnder(session.cwd, path))) {
      continue;
    }
    terminals.stop(session.id);
    terminals.delete(session.id);
  }
}

export async function releaseContainers(params: {
  containers: WorkspaceContainerPort;
  logger: Logger;
  orgId: string;
  sourceId: string;
  hosts: string[];
  worktrees: RepositoryWorktree[];
}): Promise<void> {
  for (const hostId of params.hosts) {
    await params.containers
      .release(params.orgId, `source:${params.sourceId}@${hostId}`)
      .catch((err: unknown) => {
        params.logger.warn(
          {
            orgId: params.orgId,
            sourceId: params.sourceId,
            hostId,
            err: err instanceof Error ? err.message : String(err),
          },
          'workspace container release failed',
        );
      });
  }
  for (const worktree of params.worktrees) {
    await params.containers.release(params.orgId, `worktree:${worktree.id}`).catch(() => undefined);
  }
}

export async function releaseWriteLease(
  leases: SourceWriteLeasePort,
  orgId: string,
  sourceId: string,
): Promise<void> {
  const lease = await leases.find(orgId, sourceId).catch(() => null);
  if (lease) {
    await leases.release(orgId, sourceId, lease.runId).catch(() => undefined);
  }
}

export async function releasePathOwners(
  pathOwners: SourcePathOwnerPort,
  hostPaths: Map<string, HostPaths>,
): Promise<void> {
  for (const entry of hostPaths.values()) {
    if (entry.sourcePath) {
      await pathOwners
        .release(sourcePathKey(entry.sourcePath), entry.hostId)
        .catch(() => undefined);
    }
  }
}

export async function journalRemovalPaths(
  locks: SourcePathLockPort,
  orgId: string,
  hostPaths: Map<string, HostPaths>,
  operationIds: Map<string, string>,
): Promise<void> {
  for (const entry of hostPaths.values()) {
    const operationId = operationIds.get(entry.hostId);
    if (!operationId) {
      continue;
    }
    for (const path of entry.paths) {
      await locks.appendJournal(orgId, entry.hostId, operationId, { kind: 'remove', path });
    }
  }
}

export async function releaseLocks(
  locks: SourcePathLockPort,
  orgId: string,
  acquired: string[],
  operationIds: Map<string, string>,
): Promise<void> {
  for (const hostId of acquired) {
    const operationId = operationIds.get(hostId);
    if (operationId) {
      await locks.release(orgId, hostId, operationId).catch(() => undefined);
    }
  }
}

export async function removeRows(params: {
  worktrees: RepositoryWorktreePort;
  materializations: SourceMaterializationPort;
  sources: SourceRegistryPort;
  orgId: string;
  sourceId: string;
  worktreeIds?: Set<string>;
}): Promise<void> {
  const { worktrees, materializations, sources, orgId, sourceId, worktreeIds } = params;
  if (worktreeIds) {
    for (const worktreeId of worktreeIds) {
      await worktrees.remove(orgId, worktreeId);
    }
  } else {
    for (const worktree of await worktrees.listForSource(orgId, sourceId)) {
      await worktrees.remove(orgId, worktree.id);
    }
  }
  await materializations.removeForSource(orgId, sourceId);
  await sources.remove(orgId, sourceId);
}
