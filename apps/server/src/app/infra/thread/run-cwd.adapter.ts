import { mkdirSync } from 'node:fs';
import { isAbsolute, join } from 'node:path';
import { Inject, Injectable, Logger } from '@harnesys/brix';
import type { RunEnvironment, WorkspaceRef } from '@harnesys/contracts';
import { workspaceProtectedRoots } from '../../application/threads/resolve-run-environment.ts';
import { resolveThreadRunEnvironment } from '../../application/threads/resolve-thread-run-environment.ts';
import { loadThreadRoster } from '../../application/threads/thread-roster.helpers.ts';
import { ThreadWorkspaceService } from '../../application/threads/thread-workspace.service.ts';
import { ActorDirectoryPort } from '../../domain/actor/actor-directory.port.ts';
import { AgentRegistryPort } from '../../domain/agent/agent-registry.port.ts';
import { HostFsLayoutPort } from '../../domain/machine/host-fs-layout.port.ts';
import { MachineConfigPort } from '../../domain/machine/machine-config.port.ts';
import { RepositoryWorktreePort } from '../../domain/source/repository-worktree.port.ts';
import { SourceLocationPort } from '../../domain/source/source-location.port.ts';
import { SourceRegistryPort } from '../../domain/source/source-registry.port.ts';
import { resolveRuntimePrimary } from '../../domain/thread/prepare-runtime-input.ts';
import { type ResolveRunCwdInput, RunCwdResolverPort } from '../../domain/thread/run-cwd.port.ts';
import { assertFolderAllowed, assertRelativeSubpath } from '../../domain/thread/run-environment.ts';
import { ThreadMemberRepositoryPort } from '../../domain/thread/thread-member-repository.port.ts';
import { ThreadRepositoryPort } from '../../domain/thread/thread-repository.port.ts';
import { agentMembersOf } from '../../domain/thread/thread-roster.ts';
import { isDirectory } from '../runtime/prepare-org-target-parts.ts';

@Injectable()
export class RunCwdResolverAdapter extends RunCwdResolverPort {
  private readonly logger: Logger;

  constructor(
    private readonly threads: ThreadRepositoryPort,
    private readonly threadMembers: ThreadMemberRepositoryPort,
    private readonly actors: ActorDirectoryPort,
    private readonly agents: AgentRegistryPort,
    private readonly sources: SourceRegistryPort,
    private readonly worktrees: RepositoryWorktreePort,
    private readonly layout: HostFsLayoutPort,
    private readonly machineConfig: MachineConfigPort,
    private readonly sourceLocation: SourceLocationPort,
    private readonly workspace: ThreadWorkspaceService,
    @Inject(Logger) logger: Logger,
  ) {
    super();
    this.logger = logger.child('run-cwd');
  }

  override async resolve(input: ResolveRunCwdInput): Promise<string | null> {
    if ('workspace' in input) {
      return await this.resolveWorkspace(input.orgId, input.workspace);
    }
    const thread = await this.threads.findById(input.orgId, input.threadId);
    if (!thread) {
      return null;
    }
    const roster = await loadThreadRoster(
      { members: this.threadMembers, actors: this.actors },
      input.orgId,
      input.threadId,
    );
    const agentId = agentMembersOf(roster)[0]?.agentId;
    if (!agentId) {
      return null;
    }
    const hostId = this.machineConfig.get().id;
    try {
      const environment = await this.environmentFor(input.orgId, input.threadId, agentId, hostId);
      return this.primaryDirectoryOf(input.orgId, input.threadId, environment, hostId);
    } catch (error) {
      this.logger.warn(
        {
          orgId: input.orgId,
          threadId: input.threadId,
          error: error instanceof Error ? error.message : String(error),
        },
        'run cwd resolution failed',
      );
      return null;
    }
  }

  private async resolveWorkspace(orgId: string, workspace: WorkspaceRef): Promise<string | null> {
    if (workspace.kind === 'inherit' || workspace.kind === 'thread') {
      return null;
    }
    const hostId = this.machineConfig.get().id;
    try {
      if (workspace.kind === 'folder') {
        return this.resolveFolderWorkspace(orgId, workspace, hostId);
      }
      return await this.resolveSourceWorkspace(orgId, workspace, hostId);
    } catch (error) {
      this.logger.warn(
        {
          orgId,
          workspace: workspace.kind,
          error: error instanceof Error ? error.message : String(error),
        },
        'workspace cwd resolution failed',
      );
      return null;
    }
  }

  private resolveFolderWorkspace(
    orgId: string,
    workspace: Extract<WorkspaceRef, { kind: 'folder' }>,
    hostId: string,
  ): string | null {
    if (workspace.hostId !== undefined && workspace.hostId !== hostId) {
      return null;
    }
    if (!isAbsolute(workspace.path)) {
      return null;
    }
    assertFolderAllowed(workspaceProtectedRoots(this.layout, orgId), workspace.path);
    return isDirectory(workspace.path) ? workspace.path : null;
  }

  private async resolveSourceWorkspace(
    orgId: string,
    workspace: Extract<WorkspaceRef, { kind: 'source' | 'worktree' }>,
    hostId: string,
  ): Promise<string | null> {
    if (workspace.subpath !== undefined) {
      assertRelativeSubpath(workspace.subpath);
    }
    const source = await this.sources.findById(orgId, workspace.sourceId);
    if (!source) {
      return null;
    }
    if (workspace.kind === 'worktree' && !(await this.worktreeReady(orgId, workspace, hostId))) {
      return null;
    }
    const location = await this.sourceLocation.resolve({
      orgId,
      sourceId: workspace.sourceId,
      hostId,
      ...(workspace.kind === 'worktree' ? { worktreeId: workspace.worktreeId } : {}),
    });
    const directory =
      workspace.subpath === undefined
        ? location.absoluteRoot
        : join(location.absoluteRoot, workspace.subpath);
    if (workspace.subpath !== undefined && !isDirectory(directory)) {
      mkdirSync(directory, { recursive: true });
    }
    return isDirectory(directory) ? directory : null;
  }

  private async worktreeReady(
    orgId: string,
    workspace: Extract<WorkspaceRef, { kind: 'worktree' }>,
    hostId: string,
  ): Promise<boolean> {
    const row = await this.worktrees.findById(orgId, workspace.worktreeId);
    return (
      row !== null &&
      row.sourceId === workspace.sourceId &&
      row.hostId === hostId &&
      row.state === 'ready'
    );
  }

  private async environmentFor(
    orgId: string,
    threadId: string,
    agentId: string,
    hostId: string,
  ): Promise<RunEnvironment> {
    return await resolveThreadRunEnvironment(
      {
        orgId,
        threads: this.threads,
        agents: this.agents,
        sources: this.sources,
        worktrees: this.worktrees,
        layout: this.layout,
        localHostId: hostId,
        workspace: this.workspace,
      },
      { threadId, agentId },
    );
  }

  private async primaryDirectoryOf(
    orgId: string,
    threadId: string,
    environment: RunEnvironment,
    hostId: string,
  ): Promise<string | null> {
    const primary = await resolveRuntimePrimary(
      {
        orgId,
        threadId,
        layout: this.layout,
        localHostId: hostId,
        sourceLocation: this.sourceLocation,
      },
      { environment },
    );
    if (primary.primaryKind === 'thread') {
      mkdirSync(primary.primaryDirectory, { recursive: true, mode: 0o700 });
      return primary.primaryDirectory;
    }
    if (
      environment.subpath !== undefined &&
      (primary.primaryKind === 'source' || primary.primaryKind === 'worktree') &&
      !isDirectory(primary.primaryDirectory)
    ) {
      mkdirSync(primary.primaryDirectory, { recursive: true });
    }
    return isDirectory(primary.primaryDirectory) ? primary.primaryDirectory : null;
  }
}
