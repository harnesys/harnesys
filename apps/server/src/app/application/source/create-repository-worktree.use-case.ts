import { randomUUID } from 'node:crypto';
import { resolve } from 'node:path';
import { Injectable } from '@harnesys/brix';
import type { RepositoryWorktree as PublicWorktree } from '@harnesys/contracts';
import { HostOfflineException } from '../../domain/content/content.error.ts';
import { FleetHubPort } from '../../domain/fleet/fleet-hub.port.ts';
import { NodeCommandQueuePort } from '../../domain/fleet/node-command-queue.port.ts';
import { NodeRepository } from '../../domain/fleet/node-repository.port.ts';
import { OrgConfigRevisionPort } from '../../domain/fleet/org-config-revision.port.ts';
import type { WorkerCommand } from '../../domain/fleet/worker-command.ts';
import { MachineConfigPort } from '../../domain/machine/machine-config.port.ts';
import { SourcePathLockPort } from '../../domain/source/path-lock.ts';
import { RepositoryWorktreePort } from '../../domain/source/repository-worktree.port.ts';
import type { RepositoryWorktree } from '../../domain/source/repository-worktree.ts';
import {
  GitOperationException,
  SourceDriverMismatchException,
  SourceNotFoundException,
  SourcePathInvalidException,
  SourcePathTakenException,
  WorktreeBranchInUseException,
} from '../../domain/source/source.error.ts';
import { SourceDestinationPort } from '../../domain/source/source-destination.port.ts';
import { SourceDriverPort } from '../../domain/source/source-driver.port.ts';
import { SourceMaterializationPort } from '../../domain/source/source-materialization.port.ts';
import { sourcePathKey, worktreePathFor } from '../../domain/source/source-path.ts';
import { SourcePathRegistryPort } from '../../domain/source/source-path-registry.port.ts';
import { SourceRegistryPort } from '../../domain/source/source-registry.port.ts';
import { hasGitVcs } from '../../domain/source/vcs-capability.ts';
import { WorktreeEventsPort } from '../../domain/source/worktree-events.port.ts';
import { mapGitVcsError } from './map-git-vcs-error.ts';
import { reconcileWorktreePrimary } from './reconcile-worktree-primary.ts';
import { resolveReadySourcePath } from './resolve-git-worktree.ts';
import { settleWorktree } from './settle-worktree.ts';
import { toPublicWorktree } from './to-public-worktree.ts';

export interface CreateRepositoryWorktreeInput {
  orgId: string;
  sourceId: string;
  hostId: string;
  operationId: string;
  branch: string;
  createBranch?: boolean;
  from?: string;
  issueId?: string | null;
}

@Injectable()
export class CreateRepositoryWorktreeUseCase {
  constructor(
    private readonly sources: SourceRegistryPort,
    private readonly materializations: SourceMaterializationPort,
    private readonly worktrees: RepositoryWorktreePort,
    private readonly driver: SourceDriverPort,
    private readonly machineConfig: MachineConfigPort,
    private readonly nodes: NodeRepository,
    private readonly commands: NodeCommandQueuePort,
    private readonly hub: FleetHubPort,
    private readonly revisions: OrgConfigRevisionPort,
    private readonly locks: SourcePathLockPort,
    private readonly registry: SourcePathRegistryPort,
    private readonly destination: SourceDestinationPort,
    private readonly worktreeEvents: WorktreeEventsPort,
  ) {}

  async execute(input: CreateRepositoryWorktreeInput): Promise<PublicWorktree> {
    const reserved = await this.reserve(input);
    if (reserved.reservedNow) {
      return await this.provision(input, reserved.worktree);
    }
    if (input.hostId !== this.machineConfig.get().id || reserved.worktree.state !== 'ready') {
      return toPublicWorktree(reserved.worktree, null);
    }
    return toPublicWorktree(
      reserved.worktree,
      await this.driver.observeWorktree(reserved.worktree.path).catch(() => null),
    );
  }

  async reserve(
    input: CreateRepositoryWorktreeInput,
  ): Promise<{ worktree: RepositoryWorktree; reservedNow: boolean }> {
    const branch = input.branch.trim();
    if (!branch) {
      throw new SourcePathInvalidException('branch is required');
    }
    const source = await this.sources.findById(input.orgId, input.sourceId);
    if (!source) {
      throw new SourceNotFoundException(input.sourceId);
    }
    if (!hasGitVcs(source)) {
      throw new SourceDriverMismatchException(input.sourceId, 'git', 'no-vcs');
    }
    if (!(await this.nodes.findById(input.orgId, input.hostId))) {
      throw new SourcePathInvalidException(`unknown host: ${input.hostId}`);
    }
    const sourcePath = await resolveReadySourcePath({
      materializations: this.materializations,
      orgId: input.orgId,
      sourceId: input.sourceId,
      hostId: input.hostId,
    });
    const existing = await this.existingForOperation(input);
    if (existing && existing.state !== 'failed') {
      return { worktree: existing, reservedNow: false };
    }
    await this.locks.acquire({
      orgId: input.orgId,
      hostId: input.hostId,
      operationId: input.operationId,
      kind: 'worktree.create',
      sourceId: input.sourceId,
      now: new Date().toISOString(),
    });
    try {
      const observation =
        input.hostId === this.machineConfig.get().id
          ? await this.driver.listCheckedOutBranches(sourcePath)
          : null;
      if (observation) {
        await reconcileWorktreePrimary({
          worktrees: this.worktrees,
          orgId: input.orgId,
          sourceId: input.sourceId,
          hostId: input.hostId,
          observation,
        });
        const occupant = observation.find((entry) => entry.branch === branch);
        if (occupant) {
          const row = await this.rowAtPath(input, occupant.path);
          if (row && row.state !== 'failed') {
            await this.locks.release(input.orgId, input.hostId, input.operationId);
            return { worktree: row, reservedNow: false };
          }
          throw new WorktreeBranchInUseException(branch, occupant.path);
        }
      }
      const row = await this.reserveRow(input, branch, sourcePath, existing);
      return { worktree: row, reservedNow: true };
    } catch (err) {
      await this.locks.release(input.orgId, input.hostId, input.operationId).catch(() => undefined);
      throw err;
    }
  }

  async provision(
    input: CreateRepositoryWorktreeInput,
    creating: RepositoryWorktree,
  ): Promise<PublicWorktree> {
    if (input.hostId === this.machineConfig.get().id) {
      return await this.createLocal(input, creating);
    }
    return await this.dispatchRemoteCreate(input, creating);
  }

  private async reserveRow(
    input: CreateRepositoryWorktreeInput,
    branch: string,
    sourcePath: string,
    existing: RepositoryWorktree | null,
  ): Promise<RepositoryWorktree> {
    const path = existing ? existing.path : worktreePathFor({ sourcePath, branch });
    if (!existing) {
      await this.registry.assertAvailable(input.orgId, input.hostId, path);
    }
    const canonical =
      existing || input.hostId !== this.machineConfig.get().id
        ? path
        : await this.destination.validate({
            orgId: input.orgId,
            hostId: input.hostId,
            path,
          });
    const now = new Date().toISOString();
    const row: RepositoryWorktree = {
      id: existing?.id ?? randomUUID(),
      orgId: input.orgId,
      sourceId: input.sourceId,
      hostId: input.hostId,
      branch,
      baseCommit: existing?.baseCommit ?? null,
      path: canonical,
      pathKey: sourcePathKey(canonical),
      isPrimary: false,
      layoutVersion: 2,
      state: 'creating',
      activeRunId: null,
      operationId: input.operationId,
      issueId: input.issueId ?? existing?.issueId ?? null,
      lastErrorCode: null,
      createdAt: existing?.createdAt ?? now,
      updatedAt: now,
    };
    return await this.worktrees.upsert({ ...row, layoutVersion: 2 });
  }

  private async createLocal(
    input: CreateRepositoryWorktreeInput,
    creating: RepositoryWorktree,
  ): Promise<PublicWorktree> {
    try {
      const sourcePath = await resolveReadySourcePath({
        materializations: this.materializations,
        orgId: input.orgId,
        sourceId: input.sourceId,
        hostId: input.hostId,
      });
      const localBranches = (await this.driver.listLocalBranches?.(sourcePath)) ?? [];
      const created = await this.driver.createStandaloneWorktree({
        repoPath: sourcePath,
        worktreePath: creating.path,
        branch: creating.branch,
        createBranch: input.createBranch === true && !localBranches.includes(creating.branch),
        from: input.from,
      });
      await settleWorktree(
        { worktrees: this.worktrees, worktreeEvents: this.worktreeEvents },
        {
          orgId: input.orgId,
          worktreeId: creating.id,
          sourceId: creating.sourceId,
          branch: created.branch,
          issueId: creating.issueId,
          state: 'ready',
          lastErrorCode: null,
        },
        { baseCommit: created.baseCommit },
        new Date().toISOString(),
      );
      const ready = await this.worktrees.findById(input.orgId, creating.id);
      if (!ready) {
        throw new GitOperationException(`worktree missing after create: ${creating.id}`);
      }
      const observation = await this.driver.observeWorktree(ready.path).catch(() => null);
      return toPublicWorktree(ready, observation);
    } catch (err) {
      await this.failLocalCreate(input, creating, err);
      throw err;
    } finally {
      await this.locks.release(input.orgId, input.hostId, input.operationId);
    }
  }

  private async failLocalCreate(
    input: CreateRepositoryWorktreeInput,
    creating: RepositoryWorktree,
    err: unknown,
  ): Promise<void> {
    if (err instanceof SourcePathTakenException || err instanceof WorktreeBranchInUseException) {
      await this.worktrees.remove(input.orgId, creating.id);
      return;
    }
    await this.settle(creating, 'WORKTREE_CREATE_FAILED');
    if (!(err instanceof GitOperationException)) {
      mapGitVcsError(err);
    }
  }

  private async dispatchRemoteCreate(
    input: CreateRepositoryWorktreeInput,
    creating: RepositoryWorktree,
  ): Promise<PublicWorktree> {
    if (!this.hub.hasPeer(input.orgId, input.hostId)) {
      await this.settle(creating, 'HOST_OFFLINE');
      await this.locks.release(input.orgId, input.hostId, input.operationId).catch(() => undefined);
      throw new HostOfflineException(input.hostId);
    }
    const repoPath = await resolveReadySourcePath({
      materializations: this.materializations,
      orgId: input.orgId,
      sourceId: input.sourceId,
      hostId: input.hostId,
    });
    const command: WorkerCommand = {
      type: 'SOURCE_WORKTREE_CREATE',
      operationId: input.operationId,
      sourceId: input.sourceId,
      sourceRevision: (await this.revisions.get(input.orgId)).revision,
      repoPath,
      worktreePath: creating.path,
      worktreeId: creating.id,
      branch: creating.branch,
      createBranch: input.createBranch === true,
      ...(input.from ? { from: input.from } : {}),
    };
    try {
      await this.commands.enqueue(input.orgId, input.hostId, command);
      await this.hub.routeCommand(input.orgId, input.hostId, command);
    } catch (err) {
      await this.locks.release(input.orgId, input.hostId, input.operationId).catch(() => undefined);
      throw err;
    }
    return toPublicWorktree(creating, null);
  }

  private async settle(creating: RepositoryWorktree, lastErrorCode: string): Promise<void> {
    await settleWorktree(
      { worktrees: this.worktrees, worktreeEvents: this.worktreeEvents },
      {
        orgId: creating.orgId,
        worktreeId: creating.id,
        sourceId: creating.sourceId,
        branch: creating.branch,
        issueId: creating.issueId,
        state: 'failed',
        lastErrorCode,
      },
      {},
      new Date().toISOString(),
    );
  }

  private async existingForOperation(
    input: CreateRepositoryWorktreeInput,
  ): Promise<RepositoryWorktree | null> {
    const row = await this.worktrees.findByOperationId(input.orgId, input.operationId);
    if (row && row.sourceId !== input.sourceId) {
      throw new SourcePathInvalidException(
        `operation ${input.operationId} belongs to another source`,
      );
    }
    return row;
  }

  private async rowAtPath(
    input: CreateRepositoryWorktreeInput,
    path: string,
  ): Promise<RepositoryWorktree | null> {
    const rows = await this.worktrees.listForHost(input.orgId, input.sourceId, input.hostId);
    return (
      rows.find((row) => resolve(row.path) === resolve(path) && row.state !== 'failed') ?? null
    );
  }
}
