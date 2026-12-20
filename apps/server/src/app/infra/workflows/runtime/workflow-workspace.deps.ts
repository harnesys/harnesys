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
import type { WorkflowRunRepositoryPort } from '../../../domain/workflow/run/workflow-run-repository.port.ts';

export interface WorkflowWorkspaceDeps {
  machineConfig: MachineConfigPort;
  layout: HostFsLayoutPort;
  issues: IssueRepositoryPort;
  sources: SourceRegistryPort;
  materializations: SourceMaterializationPort;
  worktrees: RepositoryWorktreePort;
  sourceLocation: SourceLocationPort;
  threadWorkspace: ThreadWorkspaceService;
  createWorktree: CreateRepositoryWorktreeUseCase;
  deleteWorktree: DeleteRepositoryWorktreeUseCase;
  nodes: NodeRepository;
  threads: ThreadRepositoryPort;
  runs: WorkflowRunRepositoryPort;
}
