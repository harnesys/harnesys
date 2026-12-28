import { randomUUID } from 'node:crypto';
import { resolve } from 'node:path';
import { Injectable } from '@harnesys/brix';
import type { SwitchWorktreeBranchResponse } from '@harnesys/contracts';
import { HostOfflineException } from '../../domain/content/content.error.ts';
import { FleetHubPort } from '../../domain/fleet/fleet-hub.port.ts';
import { NodeCommandQueuePort } from '../../domain/fleet/node-command-queue.port.ts';
import type { WorkerCommand } from '../../domain/fleet/worker-command.ts';
import { IssueExecutionPort } from '../../domain/issue/issue-execution.port.ts';
import { IssueRepositoryPort } from '../../domain/issue/issue-repository.port.ts';
import { MachineConfigPort } from '../../domain/machine/machine-config.port.ts';
import { OrgTransactionPort } from '../../domain/persistence/org-transaction.port.ts';
import { GitVcsPort } from '../../domain/source/git-vcs.port.ts';
import { MaterializationEventsPort } from '../../domain/source/materialization-events.port.ts';
import { SourcePathLockPort } from '../../domain/source/path-lock.ts';
import { RepositoryWorktreePort } from '../../domain/source/repository-worktree.port.ts';
import type { RepositoryWorktree } from '../../domain/source/repository-worktree.ts';
import {
  BranchHasNoCommitsException,
  BranchNameInvalidException,
  LegacyLayoutUnsupportedException,
  SourceMutationUnsupportedException,
  SourceNotFoundException,
  WorktreeBranchInUseException,
  WorktreeBusyException,
  WorktreeNotCleanException,
  WorktreeNotFoundException,
  WorktreeReservedException,
  WorktreeSourceNotReadyException,
} from '../../domain/source/source.error.ts';
import { SourceDriverPort } from '../../domain/source/source-driver.port.ts';
import { SourceMaterializationPort } from '../../domain/source/source-materialization.port.ts';
import { SourceRegistryPort } from '../../domain/source/source-registry.port.ts';
import { SourceRegistryEventsPort } from '../../domain/source/source-registry-events.port.ts';
import { hasGitVcs } from '../../domain/source/vcs-capability.ts';
import { WorktreeEventsPort } from '../../domain/source/worktree-events.port.ts';
import { type CheckoutEntry, rowPatchFor, switchTarget } from './switch-worktree-branch.helpers.ts';
import { resolveReadySourcePath } from './worktree-source-path.ts';

export interface SwitchWorktreeBranchInput {
  orgId: string;
  sourceId: string;
  worktreeId: string;
  branch: string;
  createFrom?: string;
  releaseIssue?: boolean;
}

@Injectable()
export class SwitchWorktreeBranchUseCase {
  constructor(
    private readonly sources: SourceRegistryPort,
    private readonly materializations: SourceMaterializationPort,
    private readonly worktrees: RepositoryWorktreePort,
    private readonly driver: SourceDriverPort,
    private readonly git: GitVcsPort,
    private readonly executions: IssueExecutionPort,
    private readonly issues: IssueRepositoryPort,
    private readonly locks: SourcePathLockPort,
    private readonly transactions: OrgTransactionPort,
    private readonly machineConfig: MachineConfigPort,
    private readonly commands: NodeCommandQueuePort,
    private readonly hub: FleetHubPort,
    private readonly worktreeEvents: WorktreeEventsPort,
    private readonly materializationEvents: MaterializationEventsPort,
    private readonly registryEvents: SourceRegistryEventsPort,
  ) {}

  async execute(input: SwitchWorktreeBranchInput): Promise<SwitchWorktreeBranchResponse> {
    const branch = input.branch.trim();
    if (!branch) {
      throw new BranchNameInvalidException(input.branch);
    }
    const source = await this.sources.findById(input.orgId, input.sourceId);
    if (!source) {
      throw new SourceNotFoundException(input.sourceId);
    }
    if (!hasGitVcs(source)) {
      throw new SourceMutationUnsupportedException('source has no git checkout');
    }
    const row = await this.worktrees.findById(input.orgId, input.worktreeId);
    if (!row || row.sourceId !== input.sourceId) {
      throw new WorktreeNotFoundException(input.worktreeId);
    }
    if (row.layoutVersion !== 2) {
      throw new LegacyLayoutUnsupportedException(row.id);
    }
    if (row.state !== 'ready') {
      throw new WorktreeSourceNotReadyException(row.sourceId, row.hostId);
    }
    const localHost = row.hostId === this.machineConfig.get().id;
    if (!localHost && !this.hub.hasPeer(input.orgId, row.hostId)) {
      throw new HostOfflineException(row.hostId);
    }
    if (localHost && !(await this.git.validateBranchName(row.path, branch))) {
      throw new BranchNameInvalidException(branch);
    }
    const repoPath = await this.repoRoot(input, row.hostId);
    const lockId = randomUUID();
    await this.locks.acquire({
      orgId: input.orgId,
      hostId: row.hostId,
      operationId: lockId,
      kind: 'switch',
      sourceId: input.sourceId,
      worktreeId: input.worktreeId,
      now: new Date().toISOString(),
    });
    try {
      if (!localHost) {
        return await this.dispatchRemote(input, row, repoPath, branch, lockId);
      }
      return await this.switchGuarded(input, row, repoPath, branch);
    } finally {
      if (localHost) {
        await this.locks.release(input.orgId, row.hostId, lockId);
      }
    }
  }

  private async dispatchRemote(
    input: SwitchWorktreeBranchInput,
    row: RepositoryWorktree,
    repoPath: string,
    branch: string,
    operationId: string,
  ): Promise<SwitchWorktreeBranchResponse> {
    if (!row.baseCommit) {
      await this.locks.release(input.orgId, row.hostId, operationId).catch(() => undefined);
      throw new BranchHasNoCommitsException(repoPath, branch);
    }
    const command: WorkerCommand = {
      type: 'SOURCE_SWITCH_BRANCH',
      operationId,
      repoPath,
      worktreePath: row.path,
      branch,
      ...(input.createFrom ? { createFrom: input.createFrom } : {}),
    };
    try {
      await this.commands.enqueue(input.orgId, row.hostId, command);
      await this.hub.routeCommand(input.orgId, row.hostId, command);
    } catch (err) {
      await this.locks.release(input.orgId, row.hostId, operationId).catch(() => undefined);
      throw err;
    }
    return { branch, head: row.baseCommit, path: row.path };
  }

  private async switchGuarded(
    input: SwitchWorktreeBranchInput,
    row: RepositoryWorktree,
    repoPath: string,
    branch: string,
  ): Promise<SwitchWorktreeBranchResponse> {
    const checkedOut = await this.driver.listCheckedOutBranches(repoPath);
    const observation = await this.driver.observeWorktree(row.path);
    await this.assertSwitchAllowed(input, row);
    const releaseIssue = input.releaseIssue === true;
    if (!input.createFrom && observation.branch === branch) {
      return await this.completeSameBranch({
        input,
        row,
        checkedOut,
        repoPath,
        branch,
        observation,
      });
    }
    await this.assertClean(input.worktreeId, row.path, observation.dirty);
    const occupant = checkedOut.find(
      (entry) => entry.branch === branch && resolve(entry.path) !== resolve(row.path),
    );
    if (occupant) {
      throw new WorktreeBranchInUseException(branch, occupant.path);
    }
    const result = await switchTarget(this.driver, row.path, repoPath, branch, input.createFrom);
    const after = await this.driver.listCheckedOutBranches(repoPath);
    await this.persist({
      input,
      target: row,
      checkedOut: after,
      branch: result.branch,
      head: result.head,
      issueId: releaseIssue ? null : row.issueId,
    });
    return { branch: result.branch, head: result.head, path: row.path };
  }
  private async assertSwitchAllowed(
    input: SwitchWorktreeBranchInput,
    row: RepositoryWorktree,
  ): Promise<void> {
    const active = (await this.executions.listActive(input.orgId)).find(
      (execution) => execution.worktreeId === input.worktreeId,
    );
    if (row.activeRunId || active) {
      throw new WorktreeBusyException(
        input.worktreeId,
        row.activeRunId ?? 'active issue execution',
      );
    }
    if (row.issueId && input.releaseIssue !== true) {
      const issue = await this.issues.findById(input.orgId, row.issueId);
      throw new WorktreeReservedException(input.worktreeId, issue?.title ?? null);
    }
  }
  private async completeSameBranch(params: {
    input: SwitchWorktreeBranchInput;
    row: RepositoryWorktree;
    checkedOut: readonly CheckoutEntry[];
    repoPath: string;
    branch: string;
    observation: { head: string | null };
  }): Promise<SwitchWorktreeBranchResponse> {
    const { input, row, checkedOut, repoPath, branch, observation } = params;
    const head = observation.head ?? row.baseCommit;
    if (!head) {
      throw new BranchHasNoCommitsException(repoPath, branch);
    }
    const issueId = input.releaseIssue === true ? null : row.issueId;
    await this.persist({ input, target: row, checkedOut, branch, head, issueId });
    return { branch, head, path: row.path };
  }

  private async assertClean(worktreeId: string, path: string, dirty: boolean): Promise<void> {
    if (!dirty) {
      return;
    }
    const status = await this.git.getFileStatus(path);
    const files = [...(status.stagedPaths ?? []), ...(status.unstagedPaths ?? [])];
    throw new WorktreeNotCleanException(
      worktreeId,
      `tracked changes${files.length > 0 ? `: ${files.join(', ')}` : ''}`,
    );
  }

  private async persist(params: {
    input: SwitchWorktreeBranchInput;
    target: RepositoryWorktree;
    checkedOut: readonly CheckoutEntry[];
    branch: string;
    head: string;
    issueId: string | null;
  }): Promise<void> {
    const { input, target, checkedOut, branch, head, issueId } = params;
    const now = new Date().toISOString();
    await this.transactions.runInTransaction(
      input.orgId,
      async () => {
        const rows = await this.worktrees.listForHost(input.orgId, input.sourceId, target.hostId);
        for (const row of rows) {
          const patch = rowPatchFor(row, target.id, checkedOut, { branch, head, issueId });
          if (patch === null) {
            continue;
          }
          await this.worktrees.upsert({
            ...row,
            layoutVersion: 2,
            branch: patch.branch,
            baseCommit: patch.baseCommit,
            issueId: patch.issueId,
            updatedAt: now,
          });
        }
        await this.bumpRevision(input, target.hostId, now);
      },
      'switch worktree branch',
    );
    this.worktreeEvents.emit({
      orgId: input.orgId,
      worktreeId: input.worktreeId,
      sourceId: input.sourceId,
      branch,
      issueId,
      state: 'ready',
      lastErrorCode: null,
    });
    this.materializationEvents.emit({
      orgId: input.orgId,
      sourceId: input.sourceId,
      hostId: target.hostId,
    });
    this.registryEvents.emit({ orgId: input.orgId, sourceId: input.sourceId });
  }

  private async bumpRevision(
    input: SwitchWorktreeBranchInput,
    hostId: string,
    now: string,
  ): Promise<void> {
    const materialization = await this.materializations.find(input.orgId, input.sourceId, hostId);
    if (
      materialization?.state !== 'ready' ||
      materialization.layoutVersion !== 2 ||
      !materialization.localPath ||
      !materialization.pathKey ||
      !materialization.operationId
    ) {
      return;
    }
    await this.materializations.upsert({
      orgId: input.orgId,
      sourceId: input.sourceId,
      hostId,
      origin: materialization.origin,
      localPath: materialization.localPath,
      pathKey: materialization.pathKey,
      layoutVersion: 2,
      operationId: materialization.operationId,
      state: materialization.state,
      lastError: materialization.lastError,
      revision: materialization.revision + 1,
      updatedAt: now,
      lastConflictPaths: materialization.lastConflictPaths,
      refreshRequired: materialization.refreshRequired,
    });
  }

  private async repoRoot(input: SwitchWorktreeBranchInput, hostId: string): Promise<string> {
    return await resolveReadySourcePath({
      materializations: this.materializations,
      orgId: input.orgId,
      sourceId: input.sourceId,
      hostId,
    });
  }
}
