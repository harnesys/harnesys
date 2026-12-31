import { randomUUID } from 'node:crypto';
import { resolve } from 'node:path';
import { Injectable } from '@harnesys/brix';
import type { SwitchWorktreeBranchResponse } from '@harnesys/contracts';
import { HostOfflineException } from '../../domain/content/content.error.ts';
import { FleetHubPort } from '../../domain/fleet/fleet-hub.port.ts';
import { NodeCommandQueuePort } from '../../domain/fleet/node-command-queue.port.ts';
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
  WorktreeNotFoundException,
  WorktreeSourceNotReadyException,
} from '../../domain/source/source.error.ts';
import { SourceDriverPort } from '../../domain/source/source-driver.port.ts';
import { SourceMaterializationPort } from '../../domain/source/source-materialization.port.ts';
import { SourceRegistryPort } from '../../domain/source/source-registry.port.ts';
import { SourceRegistryEventsPort } from '../../domain/source/source-registry-events.port.ts';
import { hasGitVcs } from '../../domain/source/vcs-capability.ts';
import { WorktreeEventsPort } from '../../domain/source/worktree-events.port.ts';
import {
  assertCleanWorktree,
  assertSwitchAllowed,
  type CheckoutEntry,
  dispatchRemoteSwitch,
  rowPatchFor,
  switchTarget,
} from './switch-worktree-branch.helpers.ts';
import { resolveReadySourcePath } from './worktree-source-path.ts';

export interface SwitchWorktreeBranchInput {
  orgId: string;
  sourceId: string;
  worktreeId: string;
  branch: string;
  createFrom?: string;
  track?: string;
  detach?: boolean;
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
    const { row, branch, localHost } = await this.resolveRequest(input);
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
        if (input.detach === true || input.track) {
          throw new BranchNameInvalidException(branch);
        }
        return await dispatchRemoteSwitch({
          input,
          row,
          repoPath,
          branch,
          operationId: lockId,
          commands: this.commands,
          hub: this.hub,
          locks: this.locks,
        });
      }
      return await this.switchGuarded(input, row, repoPath, branch);
    } finally {
      if (localHost) {
        await this.locks.release(input.orgId, row.hostId, lockId);
      }
    }
  }

  private async resolveRequest(input: SwitchWorktreeBranchInput): Promise<{
    row: RepositoryWorktree;
    branch: string;
    localHost: boolean;
  }> {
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
    await this.validateTarget(input, row, branch, localHost);
    return { row, branch, localHost };
  }

  private async validateTarget(
    input: SwitchWorktreeBranchInput,
    row: RepositoryWorktree,
    branch: string,
    localHost: boolean,
  ): Promise<void> {
    if (input.detach === true) {
      if (branch.startsWith('-') || /[\0\r\n\s]/.test(branch)) {
        throw new BranchNameInvalidException(branch);
      }
      return;
    }
    if (localHost && !(await this.git.validateBranchName(row.path, branch))) {
      throw new BranchNameInvalidException(branch);
    }
  }

  private async switchGuarded(
    input: SwitchWorktreeBranchInput,
    row: RepositoryWorktree,
    repoPath: string,
    branch: string,
  ): Promise<SwitchWorktreeBranchResponse> {
    const checkedOut = await this.driver.listCheckedOutBranches(repoPath);
    const observation = await this.driver.observeWorktree(row.path);
    await assertSwitchAllowed({
      input,
      row,
      executions: this.executions,
      issues: this.issues,
    });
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
    await assertCleanWorktree(input.worktreeId, row.path, observation.dirty, this.git);
    const occupant = checkedOut.find(
      (entry) => entry.branch === branch && resolve(entry.path) !== resolve(row.path),
    );
    if (occupant) {
      throw new WorktreeBranchInUseException(branch, occupant.path);
    }
    if (input.detach === true) {
      const result = await this.driver.checkoutDetached({
        repoPath,
        worktreePath: row.path,
        ref: branch,
      });
      const after = await this.driver.listCheckedOutBranches(repoPath);
      await this.persist({
        input,
        target: row,
        checkedOut: after,
        branch: 'HEAD',
        head: result.head,
        issueId: releaseIssue ? null : row.issueId,
      });
      return { branch: 'HEAD', head: result.head, path: row.path };
    }
    const result = await switchTarget(this.driver, {
      worktreePath: row.path,
      repoPath,
      branch,
      ...(input.createFrom ? { createFrom: input.createFrom } : {}),
      ...(input.track ? { track: input.track } : {}),
    });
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
