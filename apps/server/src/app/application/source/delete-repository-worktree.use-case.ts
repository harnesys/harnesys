import { randomUUID } from 'node:crypto';
import { Injectable, Logger } from '@harnesys/brix';
import type { DeleteRepositoryWorktreeResponse } from '@harnesys/contracts';
import { HostOfflineException } from '../../domain/content/content.error.ts';
import { FleetHubPort } from '../../domain/fleet/fleet-hub.port.ts';
import { NodeCommandQueuePort } from '../../domain/fleet/node-command-queue.port.ts';
import { OrgConfigRevisionPort } from '../../domain/fleet/org-config-revision.port.ts';
import type { WorkerCommand } from '../../domain/fleet/worker-command.ts';
import { MachineConfigPort } from '../../domain/machine/machine-config.port.ts';
import { WorkspaceContainerPort } from '../../domain/process-runtime/workspace-container.port.ts';
import { SourcePathLockPort } from '../../domain/source/path-lock.ts';
import { RepositoryWorktreePort } from '../../domain/source/repository-worktree.port.ts';
import type { RepositoryWorktree } from '../../domain/source/repository-worktree.ts';
import {
  canDeleteWorktree,
  explainWorktreeDeleteBlock,
  worktreeDeleteBlockers,
} from '../../domain/source/repository-worktree.ts';
import {
  SourceDriverMismatchException,
  SourceMutationUnsupportedException,
  SourceNotFoundException,
  WorktreeNotCleanException,
  WorktreeNotFoundException,
} from '../../domain/source/source.error.ts';
import { SourceDriverPort } from '../../domain/source/source-driver.port.ts';
import { SourceMaterializationPort } from '../../domain/source/source-materialization.port.ts';
import { SourceRegistryPort } from '../../domain/source/source-registry.port.ts';
import { hasGitVcs } from '../../domain/source/vcs-capability.ts';
import { WorktreeEventsPort } from '../../domain/source/worktree-events.port.ts';
import { resolveReadySourcePath } from './resolve-git-worktree.ts';
import { settleWorktree } from './settle-worktree.ts';

export interface DeleteRepositoryWorktreeInput {
  orgId: string;
  sourceId: string;
  worktreeId: string;
}

@Injectable()
export class DeleteRepositoryWorktreeUseCase {
  private readonly log: Logger;

  constructor(
    private readonly sources: SourceRegistryPort,
    private readonly materializations: SourceMaterializationPort,
    private readonly worktrees: RepositoryWorktreePort,
    private readonly machineConfig: MachineConfigPort,
    private readonly driver: SourceDriverPort,
    private readonly commands: NodeCommandQueuePort,
    private readonly hub: FleetHubPort,
    private readonly revisions: OrgConfigRevisionPort,
    private readonly containers: WorkspaceContainerPort,
    private readonly locks: SourcePathLockPort,
    private readonly worktreeEvents: WorktreeEventsPort,
    logger: Logger,
  ) {
    this.log = logger.child('delete-repository-worktree');
  }

  async execute(input: DeleteRepositoryWorktreeInput): Promise<DeleteRepositoryWorktreeResponse> {
    const source = await this.sources.findById(input.orgId, input.sourceId);
    if (!source) {
      throw new SourceNotFoundException(input.sourceId);
    }
    if (!hasGitVcs(source)) {
      throw new SourceDriverMismatchException(input.sourceId, 'git', 'no-vcs');
    }
    const row = await this.worktrees.findById(input.orgId, input.worktreeId);
    if (!row || row.sourceId !== input.sourceId) {
      throw new WorktreeNotFoundException(input.worktreeId);
    }
    if (row.isPrimary) {
      throw new SourceMutationUnsupportedException(
        'the primary worktree cannot be deleted; detach the source instead',
      );
    }
    if (row.activeRunId) {
      throw new WorktreeNotCleanException(
        input.worktreeId,
        `${explainWorktreeDeleteBlock({ activeRun: true, dirty: false, unpushed: false }) ?? 'worktree has active run'} (${row.path})`,
      );
    }
    const isLocalHost = row.hostId === this.machineConfig.get().id;
    if (!isLocalHost && !this.hub.hasPeer(input.orgId, row.hostId)) {
      throw new HostOfflineException(row.hostId);
    }
    const lockId = randomUUID();
    await this.locks.acquire({
      orgId: input.orgId,
      hostId: row.hostId,
      operationId: lockId,
      kind: 'worktree.remove',
      sourceId: input.sourceId,
      worktreeId: input.worktreeId,
      now: new Date().toISOString(),
    });
    if (isLocalHost) {
      return await this.deleteLocal(input, row, lockId);
    }
    return await this.dispatchRemote(input, row.operationId, lockId);
  }

  private async deleteLocal(
    input: DeleteRepositoryWorktreeInput,
    row: RepositoryWorktree,
    lockId: string,
  ): Promise<DeleteRepositoryWorktreeResponse> {
    const worktreePath = row.path;
    const operationId = row.operationId;
    try {
      const repoPath = await resolveReadySourcePath({
        materializations: this.materializations,
        orgId: input.orgId,
        sourceId: input.sourceId,
        hostId: row.hostId,
      });
      const observation = await this.driver.observeWorktree(worktreePath);
      const blockers = worktreeDeleteBlockers({ activeRunId: null, observation });
      if (!canDeleteWorktree(blockers)) {
        throw new WorktreeNotCleanException(
          input.worktreeId,
          `${explainWorktreeDeleteBlock(blockers) ?? 'worktree is not clean'}: ${worktreePath}`,
        );
      }
      await this.worktrees.setState(input.orgId, input.worktreeId, {
        state: 'removing',
        updatedAt: new Date().toISOString(),
      });
      await this.driver.removeStandaloneWorktree({ repoPath, worktreePath });
      await this.worktrees.remove(input.orgId, input.worktreeId);
      await this.releaseContainer(input.orgId, input.worktreeId);
      return { worktreeId: input.worktreeId, operationId, result: 'removed' };
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      await settleWorktree(
        { worktrees: this.worktrees, worktreeEvents: this.worktreeEvents },
        {
          orgId: input.orgId,
          worktreeId: input.worktreeId,
          sourceId: input.sourceId,
          branch: row.branch,
          issueId: row.issueId,
          state: row.state,
          lastErrorCode: 'WORKTREE_NOT_CLEAN',
        },
        {},
        new Date().toISOString(),
      );
      if (err instanceof WorktreeNotCleanException) {
        throw err;
      }
      throw new WorktreeNotCleanException(input.worktreeId, `${message}: ${worktreePath}`);
    } finally {
      await this.locks.release(input.orgId, row.hostId, lockId).catch(() => undefined);
    }
  }

  private async dispatchRemote(
    input: DeleteRepositoryWorktreeInput,
    operationId: string,
    lockId: string,
  ): Promise<DeleteRepositoryWorktreeResponse> {
    const row = await this.worktrees.findById(input.orgId, input.worktreeId);
    if (!row) {
      throw new WorktreeNotFoundException(input.worktreeId);
    }
    await this.worktrees.setState(input.orgId, input.worktreeId, {
      state: 'removing',
      updatedAt: new Date().toISOString(),
    });
    const repoPath = await resolveReadySourcePath({
      materializations: this.materializations,
      orgId: input.orgId,
      sourceId: input.sourceId,
      hostId: row.hostId,
    });
    const command: WorkerCommand = {
      type: 'SOURCE_WORKTREE_REMOVE',
      operationId: row.operationId,
      sourceId: input.sourceId,
      sourceRevision: (await this.revisions.get(input.orgId)).revision,
      repoPath,
      worktreePath: row.path,
      worktreeId: input.worktreeId,
    };
    try {
      await this.commands.enqueue(input.orgId, row.hostId, command);
      await this.hub.routeCommand(input.orgId, row.hostId, command);
    } catch (err) {
      await this.locks.release(input.orgId, row.hostId, lockId).catch(() => undefined);
      throw err;
    }
    return { worktreeId: input.worktreeId, operationId, result: 'removed' };
  }

  private async releaseContainer(orgId: string, worktreeId: string): Promise<void> {
    try {
      await this.containers.release(orgId, `worktree:${worktreeId}`);
    } catch (err) {
      this.log.warn(
        { orgId, worktreeId, err: err instanceof Error ? err.message : String(err) },
        'workspace container release failed',
      );
    }
  }
}
