import { mkdirSync } from 'node:fs';
import { Inject, Injectable, Logger } from '@harnesys/brix';
import type { RunEnvironment } from '@harnesys/contracts';
import { resolveRunEnvironment } from '../../application/threads/resolve-run-environment.ts';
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
      const environment = await this.environmentFor(
        input.orgId,
        input.threadId,
        agentId,
        thread.kind === 'issue',
        hostId,
      );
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

  private async environmentFor(
    orgId: string,
    threadId: string,
    agentId: string,
    issue: boolean,
    hostId: string,
  ): Promise<RunEnvironment> {
    const workspace = await this.workspace.read(orgId, threadId, hostId);
    const explicit = workspace.owner === 'issue' ? (workspace.ref ?? undefined) : undefined;
    const branch = workspace.owner === 'issue' ? (workspace.branch ?? undefined) : undefined;
    return await resolveRunEnvironment(
      {
        orgId,
        threads: this.threads,
        agents: this.agents,
        sources: this.sources,
        worktrees: this.worktrees,
        layout: this.layout,
        localHostId: hostId,
      },
      {
        threadId,
        agentId,
        issue,
        ...(explicit === undefined ? {} : { explicit }),
        ...(branch === undefined ? {} : { branch }),
      },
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
