import { Injectable } from '@harnesys/brix';
import type { WorkspaceRef } from '@harnesys/contracts';
import { decideWorktreeFieldPatch } from '../../domain/issue/decide-worktree-field-patch.ts';
import {
  IssueHasActiveRunException,
  IssueNotFoundException,
  IssueValidationException,
  IssueWorktreeBoundException,
} from '../../domain/issue/issue.error.ts';
import type { IssuePatch, IssueRecord } from '../../domain/issue/issue.ts';
import { IssueExecutionPort } from '../../domain/issue/issue-execution.port.ts';
import type { IssueExecution } from '../../domain/issue/issue-execution.ts';
import { IssueRepositoryPort } from '../../domain/issue/issue-repository.port.ts';
import { MachineConfigPort } from '../../domain/machine/machine-config.port.ts';
import { RepositoryWorktreePort } from '../../domain/source/repository-worktree.port.ts';
import type { RepositoryWorktree } from '../../domain/source/repository-worktree.ts';
import { SourceRegistryPort } from '../../domain/source/source-registry.port.ts';
import { ThreadValidationException } from '../../domain/thread/thread.error.ts';
import { validateWorkspaceSubpath } from '../issues/issue-subpath.ts';
import type {
  ThreadWorkspaceSnapshot,
  ThreadWorkspaceWriteOptions,
  ThreadWorkspaceWriteResult,
} from './thread-workspace.types.ts';

export interface IssueWorkspaceLocation {
  sourceId?: string | null;
  branch?: string | null;
  workspaceSubpath?: string | null;
}

export interface IssueLocationPatchOptions {
  allowActiveRun?: boolean;
  actorAgentId?: string | null;
}

@Injectable()
export class IssueWorkspaceService {
  constructor(
    private readonly issues: IssueRepositoryPort,
    private readonly executions: IssueExecutionPort,
    private readonly sources: SourceRegistryPort,
    private readonly worktrees: RepositoryWorktreePort,
    private readonly machineConfig: MachineConfigPort,
  ) {}

  async read(
    orgId: string,
    issueId: string,
    hostId = this.machineConfig.get().id,
  ): Promise<ThreadWorkspaceSnapshot> {
    const issue = await this.requireIssue(orgId, issueId);
    const bound = await this.boundWorktree(orgId, issue.id);
    const active = await this.executions.findActiveByIssue(orgId, issue.id);
    const location =
      bound === null
        ? await this.issueRef(orgId, issue, hostId)
        : worktreeRefOf(bound, issue.workspaceSubpath);
    return {
      owner: 'issue',
      ref: location.ref,
      branch: location.branch,
      locked: bound !== null || active !== null,
      lockedReason: lockReasonOf(bound, active),
      issueId: issue.id,
      worktreeId: bound?.id ?? null,
    };
  }

  async write(
    orgId: string,
    issueId: string,
    location: IssueWorkspaceLocation,
    options: ThreadWorkspaceWriteOptions = {},
  ): Promise<ThreadWorkspaceWriteResult> {
    const issue = await this.requireIssue(orgId, issueId);
    const patch = await this.issueLocationPatch(orgId, issue, location, {
      allowActiveRun: options.allowActiveRun === true,
      actorAgentId: options.actorAgentId,
    });
    const updated =
      Object.keys(patch).length === 0
        ? issue
        : await this.issues.update(orgId, issue.id, {
            ...patch,
            updatedAt: options.now ?? new Date().toISOString(),
          });
    const snapshot = await this.read(orgId, updated.id, this.machineConfig.get().id);
    return {
      owner: 'issue',
      ref: snapshot.ref,
      branch: snapshot.branch,
      thread: null,
      issue: updated,
    };
  }

  async writeRef(
    orgId: string,
    issueId: string,
    ref: WorkspaceRef | null,
    options: ThreadWorkspaceWriteOptions = {},
  ): Promise<ThreadWorkspaceWriteResult> {
    return await this.write(
      orgId,
      issueId,
      await this.locationOfRef(orgId, ref, options.branch),
      options,
    );
  }

  async issueLocationPatch(
    orgId: string,
    issue: IssueRecord,
    location: IssueWorkspaceLocation,
    options: IssueLocationPatchOptions = {},
  ): Promise<IssuePatch> {
    if (!touchesLocation(location)) {
      return {};
    }
    const bound = await this.assertLocationEditable(orgId, issue, location, options);
    return {
      ...(await this.sourcePatch(orgId, issue, location, bound)),
      ...this.subpathPatch(location.workspaceSubpath),
    };
  }

  private async assertLocationEditable(
    orgId: string,
    issue: IssueRecord,
    location: IssueWorkspaceLocation,
    options: IssueLocationPatchOptions,
  ): Promise<RepositoryWorktree | null> {
    if (options.allowActiveRun !== true) {
      const active = await this.executions.findActiveByIssue(orgId, issue.id);
      if (active !== null && !isOwnActiveRun(active, options.actorAgentId)) {
        throw new IssueHasActiveRunException(issue.id);
      }
    }
    const bound = await this.boundWorktree(orgId, issue.id);
    if (bound !== null && (location.sourceId !== undefined || location.branch !== undefined)) {
      throw new IssueWorktreeBoundException(issue.id, bound.id);
    }
    return bound;
  }

  private async sourcePatch(
    orgId: string,
    issue: IssueRecord,
    location: IssueWorkspaceLocation,
    bound: RepositoryWorktree | null,
  ): Promise<IssuePatch> {
    if (location.sourceId === undefined && location.branch === undefined) {
      return {};
    }
    const source =
      location.sourceId === undefined || location.sourceId === null
        ? undefined
        : await this.sources.findById(orgId, location.sourceId);
    const decision = decideWorktreeFieldPatch({
      current: { sourceId: issue.sourceId, branch: issue.branch },
      body: {
        ...(location.sourceId !== undefined ? { sourceId: location.sourceId } : {}),
        ...(location.branch !== undefined ? { branch: location.branch } : {}),
      },
      activeWorktreeState: boundingState(bound),
      sourceExists: () => source !== undefined,
    });
    if (decision.kind === 'bound') {
      throw new IssueWorktreeBoundException(issue.id, bound?.id ?? '');
    }
    if (decision.kind === 'unknown-source') {
      throw new IssueValidationException(`unknown source: ${decision.sourceId}`);
    }
    const patch: IssuePatch = { ...decision.patch };
    if (
      patch.sourceId !== undefined &&
      patch.sourceId !== issue.sourceId &&
      location.workspaceSubpath === undefined
    ) {
      patch.workspaceSubpath = null;
    }
    return patch;
  }

  private subpathPatch(value: string | null | undefined): IssuePatch {
    if (value === undefined) {
      return {};
    }
    return {
      workspaceSubpath: value === null ? null : validateWorkspaceSubpath(value),
    };
  }

  private async locationOfRef(
    orgId: string,
    ref: WorkspaceRef | null,
    branch: string | null | undefined,
  ): Promise<IssueWorkspaceLocation> {
    if (ref === null || ref.kind === 'inherit' || ref.kind === 'thread') {
      throw new ThreadValidationException('issue workspace must be a source or worktree');
    }
    if (ref.kind === 'folder') {
      throw new ThreadValidationException(
        'issue workspace must be a connected source or worktree; connect the folder as a source first',
      );
    }
    await this.assertSource(orgId, ref.sourceId);
    if (ref.kind === 'source') {
      return {
        sourceId: ref.sourceId,
        branch: branch ?? null,
        ...(ref.subpath === undefined ? {} : { workspaceSubpath: ref.subpath }),
      };
    }
    const row = await this.worktrees.findById(orgId, ref.worktreeId);
    if (row === null || row.sourceId !== ref.sourceId || row.state !== 'ready') {
      throw new ThreadValidationException(`worktree ${ref.worktreeId} is not ready`);
    }
    return {
      sourceId: ref.sourceId,
      branch: row.branch,
      ...(ref.subpath === undefined ? {} : { workspaceSubpath: ref.subpath }),
    };
  }

  private async issueRef(
    orgId: string,
    issue: IssueRecord,
    hostId: string,
  ): Promise<{ ref: WorkspaceRef | null; branch: string | null }> {
    const sourceId = issue.sourceId ?? (await this.sources.findDefaultSource(orgId))?.id ?? null;
    if (sourceId === null) {
      return { ref: null, branch: issue.branch };
    }
    const branch = issue.branch;
    if (branch !== null) {
      const worktree = await this.worktrees.findActiveByBranch(orgId, sourceId, hostId, branch);
      if (worktree !== null && worktree.state === 'ready') {
        return worktreeRefOf(worktree, issue.workspaceSubpath);
      }
    }
    return {
      ref: {
        kind: 'source',
        sourceId,
        ...(issue.workspaceSubpath === null ? {} : { subpath: issue.workspaceSubpath }),
      },
      branch,
    };
  }

  private async boundWorktree(orgId: string, issueId: string): Promise<RepositoryWorktree | null> {
    const rows = await this.worktrees.listForIssue(orgId, issueId);
    return rows.find((row) => row.state === 'ready' || row.state === 'creating') ?? null;
  }

  private async assertSource(orgId: string, sourceId: string): Promise<void> {
    if ((await this.sources.findById(orgId, sourceId)) === null) {
      throw new ThreadValidationException(`workspace source not found: ${sourceId}`);
    }
  }

  private async requireIssue(orgId: string, issueId: string): Promise<IssueRecord> {
    const issue = await this.issues.findById(orgId, issueId);
    if (issue === undefined) {
      throw new IssueNotFoundException(issueId);
    }
    return issue;
  }
}

function isOwnActiveRun(active: IssueExecution, actorAgentId: string | null | undefined): boolean {
  return actorAgentId !== null && actorAgentId !== undefined && active.agentId === actorAgentId;
}

function touchesLocation(location: IssueWorkspaceLocation): boolean {
  return (
    location.sourceId !== undefined ||
    location.branch !== undefined ||
    location.workspaceSubpath !== undefined
  );
}

function lockReasonOf(
  bound: RepositoryWorktree | null,
  active: IssueExecution | null,
): 'issue_worktree' | 'active_run' | null {
  if (bound !== null) {
    return 'issue_worktree';
  }
  return active === null ? null : 'active_run';
}

function worktreeRefOf(
  worktree: RepositoryWorktree,
  subpath: string | null,
): { ref: WorkspaceRef; branch: string | null } {
  return {
    ref: {
      kind: 'worktree',
      sourceId: worktree.sourceId,
      worktreeId: worktree.id,
      ...(subpath === null ? {} : { subpath }),
    },
    branch: worktree.branch,
  };
}

function boundingState(worktree: RepositoryWorktree | null): 'ready' | 'creating' | null {
  if (worktree === null) {
    return null;
  }
  return worktree.state === 'ready' || worktree.state === 'creating' ? worktree.state : null;
}
