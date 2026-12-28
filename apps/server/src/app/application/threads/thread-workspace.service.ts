import { statSync } from 'node:fs';
import { isAbsolute } from 'node:path';
import { Injectable } from '@harnesys/brix';
import type { WorkspaceRef } from '@harnesys/contracts';
import type { IssueRecord } from '../../domain/issue/issue.ts';
import { HostFsLayoutPort } from '../../domain/machine/host-fs-layout.port.ts';
import { MachineConfigPort } from '../../domain/machine/machine-config.port.ts';
import { RepositoryWorktreePort } from '../../domain/source/repository-worktree.port.ts';
import { SourceRegistryPort } from '../../domain/source/source-registry.port.ts';
import { assertFolderAllowed } from '../../domain/thread/run-environment.ts';
import {
  ThreadNotFoundException,
  ThreadValidationException,
} from '../../domain/thread/thread.error.ts';
import type { ThreadRecord } from '../../domain/thread/thread.ts';
import { ThreadRepositoryPort } from '../../domain/thread/thread-repository.port.ts';
import type {
  IssueLocationPatchOptions,
  IssueWorkspaceLocation,
} from './issue-workspace.service.ts';
import { IssueWorkspaceService } from './issue-workspace.service.ts';
import { workspaceProtectedRoots } from './resolve-run-environment.ts';
import type {
  ThreadWorkspaceSnapshot,
  ThreadWorkspaceWriteOptions,
  ThreadWorkspaceWriteResult,
} from './thread-workspace.types.ts';

@Injectable()
export class ThreadWorkspaceService {
  constructor(
    private readonly threads: ThreadRepositoryPort,
    private readonly issues: IssueWorkspaceService,
    private readonly sources: SourceRegistryPort,
    private readonly worktrees: RepositoryWorktreePort,
    private readonly layout: HostFsLayoutPort,
    private readonly machineConfig: MachineConfigPort,
  ) {}

  async read(
    orgId: string,
    threadId: string,
    hostId = this.machineConfig.get().id,
  ): Promise<ThreadWorkspaceSnapshot> {
    const thread = await this.requireThread(orgId, threadId);
    if (thread.kind === 'issue' && thread.issueId != null) {
      return await this.issues.read(orgId, thread.issueId, hostId);
    }
    const active = await this.threads.findActiveRun(orgId, thread.id);
    return {
      owner: 'thread',
      ref: thread.workspaceRef,
      branch: null,
      locked: active !== undefined,
      lockedReason: active === undefined ? null : 'active_run',
      issueId: null,
      worktreeId: null,
    };
  }

  async resolveRef(orgId: string, ref: WorkspaceRef | null): Promise<WorkspaceRef | null> {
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
    if (row === null || row.sourceId !== ref.sourceId) {
      throw new ThreadValidationException(`workspace worktree not found: ${ref.worktreeId}`);
    }
    if (row.state !== 'ready') {
      throw new ThreadValidationException(`worktree ${ref.worktreeId} is not ready`);
    }
    return ref;
  }

  async write(
    orgId: string,
    threadId: string,
    ref: WorkspaceRef | null,
    options: ThreadWorkspaceWriteOptions = {},
  ): Promise<ThreadWorkspaceWriteResult> {
    const thread = await this.requireThread(orgId, threadId);
    if (thread.kind === 'issue' && thread.issueId != null) {
      return await this.issues.writeRef(orgId, thread.issueId, ref, options);
    }
    return await this.writeThread(orgId, thread.id, ref, options);
  }

  async writeThread(
    orgId: string,
    threadId: string,
    ref: WorkspaceRef | null,
    options: ThreadWorkspaceWriteOptions = {},
  ): Promise<ThreadWorkspaceWriteResult> {
    const thread = await this.requireThread(orgId, threadId);
    if (thread.kind === 'issue') {
      throw new ThreadValidationException(
        'issue location is managed by the issue; update the issue source, subpath and branch',
      );
    }
    if (options.allowActiveRun !== true) {
      const active = await this.threads.findActiveRun(orgId, thread.id);
      if (active !== undefined) {
        throw new ThreadValidationException(
          'thread workspace is locked while a run is active; wait for the run to finish',
        );
      }
    }
    const resolved = await this.resolveRef(orgId, ref);
    const updated = await this.threads.setWorkspaceRef(orgId, thread.id, resolved);
    return {
      owner: 'thread',
      ref: updated.workspaceRef,
      branch: null,
      thread: updated,
      issue: null,
    };
  }

  async issueLocationPatch(
    orgId: string,
    issue: IssueRecord,
    location: IssueWorkspaceLocation,
    options: IssueLocationPatchOptions = {},
  ) {
    return await this.issues.issueLocationPatch(orgId, issue, location, options);
  }

  private async folderRef(
    orgId: string,
    ref: Extract<WorkspaceRef, { kind: 'folder' }>,
  ): Promise<WorkspaceRef> {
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
    if ((await this.sources.findById(orgId, sourceId)) === null) {
      throw new ThreadValidationException(`workspace source not found: ${sourceId}`);
    }
  }

  private async requireThread(orgId: string, threadId: string): Promise<ThreadRecord> {
    const thread = await this.threads.findById(orgId, threadId);
    if (thread === undefined) {
      throw new ThreadNotFoundException(threadId);
    }
    return thread;
  }
}

function isDirectory(path: string): boolean {
  try {
    return statSync(path).isDirectory();
  } catch {
    return false;
  }
}
