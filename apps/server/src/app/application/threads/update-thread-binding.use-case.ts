import { statSync } from 'node:fs';
import { isAbsolute } from 'node:path';
import { Injectable } from '@harnesys/brix';
import type { ThreadSummary, UpdateThreadBindingBody, WorkspaceRef } from '@harnesys/contracts';
import { ExecutionProfilePort } from '../../domain/execution-profile/execution-profile.port.ts';
import type { Principal } from '../../domain/identity/principal.ts';
import { MachineConfigPort } from '../../domain/machine/machine-config.port.ts';
import { OrgTransactionPort } from '../../domain/persistence/org-transaction.port.ts';
import { RepositoryWorktreePort } from '../../domain/source/repository-worktree.port.ts';
import { SourceMaterializationPort } from '../../domain/source/source-materialization.port.ts';
import { SourcePathUnavailableException } from '../../domain/source/source-path.error.ts';
import { SourceRegistryPort } from '../../domain/source/source-registry.port.ts';
import {
  ThreadNotFoundException,
  ThreadValidationException,
} from '../../domain/thread/thread.error.ts';
import type { ThreadRecord } from '../../domain/thread/thread.ts';
import { ThreadRepositoryPort } from '../../domain/thread/thread-repository.port.ts';
import { ThreadAccessService } from './thread-access.service.ts';
import { ThreadBroadcastNotifier } from './thread-broadcast.notifier.ts';
import { ThreadSummaryAssembler } from './thread-summary.assembler.ts';
import { ThreadWorkspaceService } from './thread-workspace.service.ts';

export interface UpdateThreadBindingRequest {
  orgId: string;
  threadId: string;
  body: UpdateThreadBindingBody;
  principal?: Principal;
}

export interface ApplyTriggerWorkspaceRequest {
  orgId: string;
  threadId: string;
  workspace: WorkspaceRef;
}

@Injectable()
export class UpdateThreadBindingUseCase {
  constructor(
    private readonly threads: ThreadRepositoryPort,
    private readonly profiles: ExecutionProfilePort,
    private readonly sources: SourceRegistryPort,
    private readonly worktrees: RepositoryWorktreePort,
    private readonly materializations: SourceMaterializationPort,
    private readonly machineConfig: MachineConfigPort,
    private readonly transactions: OrgTransactionPort,
    private readonly assembler: ThreadSummaryAssembler,
    private readonly access: ThreadAccessService,
    private readonly notifier: ThreadBroadcastNotifier,
    private readonly workspace: ThreadWorkspaceService,
  ) {}

  async execute(request: UpdateThreadBindingRequest): Promise<ThreadSummary> {
    const thread = await this.threads.findById(request.orgId, request.threadId);
    if (!thread) {
      throw new ThreadNotFoundException(request.threadId);
    }
    if (request.principal) {
      await this.access.assertWrite(request.orgId, thread, request.principal);
    }
    if (request.body.runProfileId) {
      await this.assertProfile(request.orgId, request.body.runProfileId);
    }
    if (thread.kind === 'issue' && request.body.workspaceRef !== undefined) {
      throw new ThreadValidationException(
        'issue location is managed by the issue; update the issue source, subpath and branch',
      );
    }
    const workspaceRef =
      request.body.workspaceRef !== undefined
        ? await this.workspace.resolveRef(request.orgId, request.body.workspaceRef)
        : undefined;
    const updated = await this.transactions.runInTransaction(request.orgId, () =>
      this.applyBinding(request, workspaceRef),
    );
    const summary = await this.assembler.execute({
      orgId: request.orgId,
      thread: updated,
    });
    await this.notifier.publishSummary(request.orgId, summary);
    return summary;
  }

  async assertTriggerWorkspace(request: { orgId: string; workspace: WorkspaceRef }): Promise<void> {
    const { orgId, workspace } = request;
    const host = this.machineConfig.get();
    if (workspace.kind === 'folder') {
      this.assertTriggerFolder(workspace, host);
      return;
    }
    if (workspace.kind === 'source') {
      await this.assertTriggerSource(orgId, workspace.sourceId, host);
      return;
    }
    if (workspace.kind === 'worktree') {
      await this.assertTriggerWorktree(orgId, workspace, host);
    }
  }

  private assertTriggerFolder(
    workspace: Extract<WorkspaceRef, { kind: 'folder' }>,
    host: { id: string; name: string },
  ): void {
    if (workspace.hostId !== undefined && workspace.hostId !== host.id) {
      return;
    }
    this.assertAvailableFolder(workspace.path, host.name);
  }

  private async assertTriggerWorktree(
    orgId: string,
    workspace: Extract<WorkspaceRef, { kind: 'worktree' }>,
    host: { id: string; name: string },
  ): Promise<void> {
    const row = await this.worktrees.findById(orgId, workspace.worktreeId);
    if (row === null || row.sourceId !== workspace.sourceId) {
      throw new SourcePathUnavailableException(workspace.worktreeId, [host.name]);
    }
    if (row.hostId !== host.id || row.state !== 'ready' || row.layoutVersion < 2) {
      throw new SourcePathUnavailableException(row.path, [host.name]);
    }
    this.assertAvailableFolder(row.path, host.name);
    await this.assertTriggerSource(orgId, workspace.sourceId, host);
  }

  private async assertTriggerSource(
    orgId: string,
    sourceId: string,
    host: { id: string; name: string },
  ): Promise<void> {
    if (!(await this.sources.findById(orgId, sourceId))) {
      throw new SourcePathUnavailableException(sourceId, [host.name]);
    }
    const materialization = await this.materializations.find(orgId, sourceId, host.id);
    if (
      materialization === null ||
      materialization.state !== 'ready' ||
      materialization.layoutVersion < 2 ||
      materialization.localPath === null
    ) {
      throw new SourcePathUnavailableException(materialization?.localPath ?? sourceId, [host.name]);
    }
    this.assertAvailableFolder(materialization.localPath, host.name);
  }

  private assertAvailableFolder(path: string, hostName: string): void {
    if (!isAbsolute(path) || !isDirectory(path)) {
      throw new SourcePathUnavailableException(path, [hostName]);
    }
  }

  async applyTriggerWorkspace(request: ApplyTriggerWorkspaceRequest): Promise<boolean> {
    const thread = await this.threads.findById(request.orgId, request.threadId);
    if (!thread) {
      throw new ThreadNotFoundException(request.threadId);
    }
    const workspaceRef = await this.workspace.resolveRef(request.orgId, request.workspace);
    if (workspaceRef === null || workspaceRefEquals(workspaceRef, thread.workspaceRef)) {
      return false;
    }
    const result = await this.workspace.writeThread(request.orgId, thread.id, workspaceRef, {
      allowActiveRun: true,
    });
    if (result.thread === null) {
      return false;
    }
    await this.notifier.publishSummary(
      request.orgId,
      await this.assembler.execute({ orgId: request.orgId, thread: result.thread }),
    );
    return true;
  }

  private async applyBinding(
    request: UpdateThreadBindingRequest,
    workspaceRef: WorkspaceRef | null | undefined,
  ): Promise<ThreadRecord> {
    const current = await this.threads.findById(request.orgId, request.threadId);
    if (!current) {
      throw new ThreadNotFoundException(request.threadId);
    }
    const workspaceChanged =
      workspaceRef !== undefined && !workspaceRefEquals(workspaceRef, current.workspaceRef);
    if (workspaceChanged) {
      const snapshot = await this.workspace.read(request.orgId, current.id);
      if (snapshot.lockedReason === 'active_run') {
        throw new ThreadValidationException(
          'thread workspace is locked while a run is active; wait for the run to finish',
        );
      }
    }
    const profileChanged =
      request.body.runProfileId !== undefined && request.body.runProfileId !== current.runProfileId;
    if (profileChanged && (await this.threads.threadHasRuns(request.orgId, current.id))) {
      throw new ThreadValidationException('thread profile is locked after the first run');
    }
    return await this.threads.patch(request.orgId, current.id, {
      ...(request.body.runProfileId !== undefined
        ? { runProfileId: request.body.runProfileId }
        : {}),
      ...(workspaceChanged ? { workspaceRef } : {}),
    });
  }

  private async assertProfile(orgId: string, profileId: string): Promise<void> {
    if (!(await this.profiles.findById(orgId, profileId))) {
      throw new ThreadValidationException(`execution profile not found: ${profileId}`);
    }
  }
}

function workspaceRefEquals(left: WorkspaceRef | null, right: WorkspaceRef | null): boolean {
  return JSON.stringify(left) === JSON.stringify(right);
}

function isDirectory(path: string): boolean {
  try {
    return statSync(path).isDirectory();
  } catch {
    return false;
  }
}
