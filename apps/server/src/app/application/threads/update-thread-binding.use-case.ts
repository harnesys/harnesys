import { statSync } from 'node:fs';
import { isAbsolute } from 'node:path';
import { Injectable } from '@harnesys/brix';
import type { ThreadSummary, UpdateThreadBindingBody, WorkspaceRef } from '@harnesys/contracts';
import { ExecutionProfilePort } from '../../domain/execution-profile/execution-profile.port.ts';
import type { Principal } from '../../domain/identity/principal.ts';
import { HostFsLayoutPort } from '../../domain/machine/host-fs-layout.port.ts';
import { MachineConfigPort } from '../../domain/machine/machine-config.port.ts';
import { OrgTransactionPort } from '../../domain/persistence/org-transaction.port.ts';
import { RepositoryWorktreePort } from '../../domain/source/repository-worktree.port.ts';
import { WorktreeNotFoundException } from '../../domain/source/source.error.ts';
import { SourceMaterializationPort } from '../../domain/source/source-materialization.port.ts';
import { SourcePathUnavailableException } from '../../domain/source/source-path.error.ts';
import { SourceRegistryPort } from '../../domain/source/source-registry.port.ts';
import { assertFolderAllowed } from '../../domain/thread/run-environment.ts';
import {
  ThreadNotFoundException,
  ThreadValidationException,
} from '../../domain/thread/thread.error.ts';
import { ThreadRepositoryPort } from '../../domain/thread/thread-repository.port.ts';
import { workspaceProtectedRoots } from './resolve-run-environment.ts';
import { ThreadAccessService } from './thread-access.service.ts';
import { ThreadBroadcastNotifier } from './thread-broadcast.notifier.ts';
import { ThreadSummaryAssembler } from './thread-summary.assembler.ts';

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
    private readonly layout: HostFsLayoutPort,
    private readonly transactions: OrgTransactionPort,
    private readonly assembler: ThreadSummaryAssembler,
    private readonly access: ThreadAccessService,
    private readonly notifier: ThreadBroadcastNotifier,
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
    const workspaceRef =
      request.body.workspaceRef !== undefined
        ? await this.resolveWorkspaceRef(request.orgId, request.body.workspaceRef)
        : undefined;
    const updated = await this.transactions.runInTransaction(request.orgId, async () => {
      const current = await this.threads.findById(request.orgId, thread.id);
      if (!current) {
        throw new ThreadNotFoundException(request.threadId);
      }
      const bindingLocked = await this.threads.threadHasRuns(request.orgId, thread.id);
      if (bindingLocked && bindingChanged(request, current, workspaceRef)) {
        throw new ThreadValidationException('thread binding is locked after the first run');
      }
      const patched = await this.threads.patch(request.orgId, thread.id, {
        ...(request.body.runProfileId !== undefined
          ? { runProfileId: request.body.runProfileId }
          : {}),
        ...(workspaceRef !== undefined ? { workspaceRef } : {}),
      });
      return patched;
    });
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
    const workspaceRef = await this.resolveWorkspaceRef(request.orgId, request.workspace);
    if (workspaceRef === null || workspaceRefEquals(workspaceRef, thread.workspaceRef)) {
      return false;
    }
    const updated = await this.threads.setWorkspaceRef(request.orgId, thread.id, workspaceRef);
    await this.notifier.publishSummary(
      request.orgId,
      await this.assembler.execute({ orgId: request.orgId, thread: updated }),
    );
    return true;
  }

  private async assertProfile(orgId: string, profileId: string): Promise<void> {
    if (!(await this.profiles.findById(orgId, profileId))) {
      throw new ThreadValidationException(`execution profile not found: ${profileId}`);
    }
  }

  private async resolveWorkspaceRef(
    orgId: string,
    ref: WorkspaceRef | null,
  ): Promise<WorkspaceRef | null> {
    if (ref === null || ref.kind === 'inherit' || ref.kind === 'thread') {
      return ref;
    }
    if (ref.kind === 'folder') {
      return this.folderRef(orgId, ref);
    }
    await this.assertSource(orgId, ref.sourceId);
    if (ref.kind === 'source') {
      return ref;
    }
    const row = await this.worktrees.findById(orgId, ref.worktreeId);
    if (!row || row.sourceId !== ref.sourceId) {
      throw new WorktreeNotFoundException(ref.worktreeId);
    }
    if (row.state !== 'ready') {
      throw new ThreadValidationException(`worktree ${ref.worktreeId} is not ready`);
    }
    return ref;
  }

  private folderRef(orgId: string, ref: Extract<WorkspaceRef, { kind: 'folder' }>): WorkspaceRef {
    if (!isAbsolute(ref.path)) {
      throw new ThreadValidationException(`workspace folder must be absolute: ${ref.path}`);
    }
    assertFolderAllowed(workspaceProtectedRoots(this.layout, orgId), ref.path);
    const localHostId = this.machineConfig.get().id;
    if (ref.hostId !== undefined && ref.hostId !== localHostId) {
      return ref;
    }
    if (!isDirectory(ref.path)) {
      throw new ThreadValidationException(
        `workspace folder not found on host ${localHostId}: ${ref.path}`,
      );
    }
    return { ...ref, hostId: ref.hostId ?? localHostId };
  }

  private async assertSource(orgId: string, sourceId: string): Promise<void> {
    if (!(await this.sources.findById(orgId, sourceId))) {
      throw new ThreadValidationException(`workspace source not found: ${sourceId}`);
    }
  }
}

function bindingChanged(
  request: UpdateThreadBindingRequest,
  thread: {
    runProfileId: string | null;
    workspaceRef: WorkspaceRef | null;
  },
  workspaceRef: WorkspaceRef | null | undefined,
): boolean {
  if (
    request.body.runProfileId !== undefined &&
    request.body.runProfileId !== thread.runProfileId
  ) {
    return true;
  }
  return workspaceRef !== undefined && !workspaceRefEquals(workspaceRef, thread.workspaceRef);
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
