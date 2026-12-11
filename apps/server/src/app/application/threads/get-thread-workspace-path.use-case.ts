import { isAbsolute, join } from 'node:path';
import { Injectable } from '@harnesys/brix';
import type { WorkspaceRef } from '@harnesys/contracts';
import { MachineConfigPort } from '../../domain/machine/machine-config.port.ts';
import { RepositoryWorktreePort } from '../../domain/source/repository-worktree.port.ts';
import { SourceLocationPort } from '../../domain/source/source-location.port.ts';
import { assertRelativeSubpath } from '../../domain/thread/run-environment.ts';
import { ThreadNotFoundException } from '../../domain/thread/thread.error.ts';
import { ThreadRepositoryPort } from '../../domain/thread/thread-repository.port.ts';

export interface GetThreadWorkspacePathRequest {
  orgId: string;
  threadId: string;
  hostId?: string;
}

export interface ThreadWorkspacePath {
  path: string | null;
}

@Injectable()
export class GetThreadWorkspacePathUseCase {
  constructor(
    private readonly threads: ThreadRepositoryPort,
    private readonly sourceLocation: SourceLocationPort,
    private readonly worktrees: RepositoryWorktreePort,
    private readonly machineConfig: MachineConfigPort,
  ) {}

  async execute(request: GetThreadWorkspacePathRequest): Promise<ThreadWorkspacePath> {
    const thread = await this.threads.findById(request.orgId, request.threadId);
    if (!thread) {
      throw new ThreadNotFoundException(request.threadId);
    }
    const hostId = request.hostId ?? this.machineConfig.get().id;
    return { path: await this.resolvePath(request.orgId, thread.workspaceRef, hostId) };
  }

  private async resolvePath(
    orgId: string,
    ref: WorkspaceRef | null,
    hostId: string,
  ): Promise<string | null> {
    if (ref === null || ref.kind === 'inherit' || ref.kind === 'thread') {
      return null;
    }
    if (ref.kind === 'folder') {
      if (ref.hostId !== undefined && ref.hostId !== hostId) {
        return null;
      }
      return isAbsolute(ref.path) ? ref.path : null;
    }
    if (ref.kind === 'source') {
      const root = await this.sourceRoot(orgId, ref.sourceId, hostId);
      return root === null ? null : appendSubpath(root, ref.subpath);
    }
    const worktree = await this.worktrees.findById(orgId, ref.worktreeId);
    if (worktree === null || worktree.hostId !== hostId) {
      return null;
    }
    return appendSubpath(worktree.path, ref.subpath);
  }

  private async sourceRoot(
    orgId: string,
    sourceId: string,
    hostId: string,
  ): Promise<string | null> {
    try {
      const location = await this.sourceLocation.resolve({ orgId, sourceId, hostId });
      return location.absoluteRoot;
    } catch {
      return null;
    }
  }
}

function appendSubpath(root: string, subpath: string | undefined): string | null {
  if (subpath === undefined) {
    return root;
  }
  try {
    assertRelativeSubpath(subpath);
  } catch {
    return null;
  }
  return join(root, subpath);
}
