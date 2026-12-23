import { Injectable } from '@harnesys/brix';
import type {
  WorkflowWorkspaceRef,
  WorkflowWorktreeResult,
  WorkspaceRef,
} from '@harnesys/contracts';
import type { CreateRepositoryWorktreeUseCase } from '../../../application/source/create-repository-worktree.use-case.ts';
import type { DeleteRepositoryWorktreeUseCase } from '../../../application/source/delete-repository-worktree.use-case.ts';
import type { ThreadWorkspaceService } from '../../../application/threads/thread-workspace.service.ts';
import type { NodeRepository } from '../../../domain/fleet/node-repository.port.ts';
import type { IssueRepositoryPort } from '../../../domain/issue/issue-repository.port.ts';
import type { HostFsLayoutPort } from '../../../domain/machine/host-fs-layout.port.ts';
import type { MachineConfigPort } from '../../../domain/machine/machine-config.port.ts';
import type { RepositoryWorktreePort } from '../../../domain/source/repository-worktree.port.ts';
import type { SourceLocationPort } from '../../../domain/source/source-location.port.ts';
import type { SourceMaterializationPort } from '../../../domain/source/source-materialization.port.ts';
import type { SourceRegistryPort } from '../../../domain/source/source-registry.port.ts';
import type { ThreadRepositoryPort } from '../../../domain/thread/thread-repository.port.ts';
import type { WorkflowRunRecord } from '../../../domain/workflow/run/workflow-run.ts';
import type { WorkflowRunRepositoryPort } from '../../../domain/workflow/run/workflow-run-repository.port.ts';
import type { WorkflowScriptPlacement } from '../../../domain/workflow/run/workflow-script.port.ts';
import { WorkflowScriptPlacementPort } from '../../../domain/workflow/run/workflow-script.port.ts';
import {
  issueIdOfWorkflowRun,
  type WorkflowAgentWorkspaceResolution,
  type WorkflowItemWorktreeOutcome,
  WorkflowWorkspaceResolverPort,
} from '../../../domain/workflow/run/workflow-workspace.port.ts';
import type { WorkflowWorkspaceDeps } from './workflow-workspace.deps.ts';
import {
  cleanupWorkflowItemWorktree,
  ensureWorkflowItemWorktree,
  findWorkflowItemWorktree,
} from './workflow-workspace.item-worktrees.ts';
import {
  placeWorkflowScript,
  resolveIssueWorkspaceRef,
  threadWorkspaceRefOfRun,
} from './workflow-workspace.placement.ts';
import { errorMessage } from './workflow-workspace.util.ts';

interface AgentWorkspaceInput {
  orgId: string;
  run: WorkflowRunRecord;
  workspace?: WorkflowWorkspaceRef;
  issueId?: string;
  itemWorktree?: WorkflowWorktreeResult;
}

@Injectable()
export class WorkflowWorkspaceResolverAdapter
  extends WorkflowWorkspaceResolverPort
  implements WorkflowScriptPlacementPort
{
  private readonly deps: WorkflowWorkspaceDeps;

  constructor(
    machineConfig: MachineConfigPort,
    layout: HostFsLayoutPort,
    issues: IssueRepositoryPort,
    sources: SourceRegistryPort,
    materializations: SourceMaterializationPort,
    worktrees: RepositoryWorktreePort,
    sourceLocation: SourceLocationPort,
    threadWorkspace: ThreadWorkspaceService,
    createWorktree: CreateRepositoryWorktreeUseCase,
    deleteWorktree: DeleteRepositoryWorktreeUseCase,
    nodes: NodeRepository,
    threads: ThreadRepositoryPort,
    runs: WorkflowRunRepositoryPort,
  ) {
    super();
    this.deps = {
      machineConfig,
      layout,
      issues,
      sources,
      materializations,
      worktrees,
      sourceLocation,
      threadWorkspace,
      createWorktree,
      deleteWorktree,
      nodes,
      threads,
      runs,
    };
  }

  override async resolveAgentWorkspace(
    input: AgentWorkspaceInput,
  ): Promise<WorkflowAgentWorkspaceResolution> {
    const workspace = await this.requestedWorkspace(input);
    if (workspace === undefined) {
      return {
        ok: false,
        message:
          'workspace not set: the node has no workspace, the origin thread has no workspace, and the organization has no default source; set node.workspace or bind a workspace to the thread',
        details: { code: 'workspace_unavailable' },
      };
    }
    if (workspace.kind === 'worktree-per-item') {
      return this.worktreePerItemWorkspace(input);
    }
    if (workspace.kind === 'issue') {
      return await this.issueWorkspace(input);
    }
    return await this.resolvedWorkspace(input.orgId, workspace);
  }

  private async requestedWorkspace(
    input: AgentWorkspaceInput,
  ): Promise<WorkflowWorkspaceRef | undefined> {
    const requested: WorkflowWorkspaceRef = input.workspace ?? { kind: 'inherit' };
    if (requested.kind !== 'inherit' && requested.kind !== 'thread') {
      return requested;
    }
    const threadRef = await threadWorkspaceRefOfRun(this.deps, input.orgId, input.run);
    if (
      threadRef !== null &&
      threadRef !== undefined &&
      threadRef.kind !== 'inherit' &&
      threadRef.kind !== 'thread'
    ) {
      return threadRef;
    }
    const issueId = input.issueId ?? issueIdOfWorkflowRun(input.run);
    if (issueId !== undefined) {
      const issueRef = await resolveIssueWorkspaceRef(this.deps, input.orgId, issueId);
      if (issueRef.ok) {
        return issueRef.ref;
      }
    }
    const defaultSource = await this.deps.sources.findDefaultSource(input.orgId);
    if (defaultSource !== null) {
      return { kind: 'source', sourceId: defaultSource.id };
    }
    return undefined;
  }

  private worktreePerItemWorkspace(input: AgentWorkspaceInput): WorkflowAgentWorkspaceResolution {
    if (input.itemWorktree === undefined) {
      return this.unavailable('worktree-per-item workspace requires a foreach item worktree', {
        code: 'workspace_unavailable',
        workspaceKind: 'worktree-per-item',
      });
    }
    return {
      ok: true,
      workspaceRef: {
        kind: 'worktree',
        sourceId: input.itemWorktree.sourceId,
        worktreeId: input.itemWorktree.worktreeId,
      },
    };
  }

  private async issueWorkspace(
    input: AgentWorkspaceInput,
  ): Promise<WorkflowAgentWorkspaceResolution> {
    const issueId = input.issueId ?? issueIdOfWorkflowRun(input.run);
    if (issueId === undefined) {
      return this.unavailable('issue workspace requires a run started from an issue', {
        code: 'workspace_unavailable',
        workspaceKind: 'issue',
      });
    }
    const resolved = await resolveIssueWorkspaceRef(this.deps, input.orgId, issueId);
    if (!resolved.ok) {
      return this.unavailable(resolved.message, resolved.details);
    }
    return { ok: true, workspaceRef: resolved.ref };
  }

  private async resolvedWorkspace(
    orgId: string,
    workspace: WorkspaceRef,
  ): Promise<WorkflowAgentWorkspaceResolution> {
    try {
      const resolved = await this.deps.threadWorkspace.resolveRef(orgId, workspace);
      if (resolved === null) {
        return { ok: true };
      }
      return { ok: true, workspaceRef: resolved };
    } catch (error) {
      return this.unavailable(errorMessage(error), { code: 'workspace_unavailable' });
    }
  }

  override async resolvePlacement(input: {
    orgId: string;
    workspace?: WorkflowWorkspaceRef;
    cwd?: string;
    issueId?: string;
    runId: string;
  }): Promise<WorkflowScriptPlacement> {
    return await placeWorkflowScript(this.deps, input);
  }

  override async ensureItemWorktree(input: {
    orgId: string;
    run: WorkflowRunRecord;
    itemPathKey: string;
    itemKey: string;
    itemIndex?: number;
    workspace: WorkflowWorkspaceRef;
    issueId?: string;
    item?: unknown;
    policy?: 'keep' | 'cleanup-on-success';
  }): Promise<WorkflowItemWorktreeOutcome> {
    return await ensureWorkflowItemWorktree(this.deps, input);
  }

  override async findItemWorktree(input: {
    orgId: string;
    runId: string;
    itemPathKey: string;
  }): Promise<WorkflowWorktreeResult | undefined> {
    return await findWorkflowItemWorktree(this.deps, input);
  }

  override async cleanupItemWorktree(input: {
    orgId: string;
    result: WorkflowWorktreeResult;
    policy: 'keep' | 'cleanup-on-success';
    success: boolean;
  }): Promise<WorkflowWorktreeResult> {
    return await cleanupWorkflowItemWorktree(this.deps, input);
  }

  private unavailable(
    message: string,
    details?: Record<string, unknown>,
  ): WorkflowAgentWorkspaceResolution {
    return {
      ok: false,
      message,
      ...(details === undefined ? {} : { details }),
    };
  }
}
