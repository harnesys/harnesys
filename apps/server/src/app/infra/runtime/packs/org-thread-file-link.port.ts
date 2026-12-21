import { stat } from 'node:fs/promises';
import { basename, isAbsolute, join, relative, resolve, sep } from 'node:path';
import type {
  AgentSourcePathPort,
  CapabilityScope,
  ResolvedSourcePathRef,
  ThreadFileLinkInput,
  ThreadFileLinkRecord,
  ThreadFileLinkTarget,
} from 'harnesys';
import { ThreadFileLinkPort } from 'harnesys';
import { agentSourceErrorMessage } from 'harnesys/packs';
import {
  resolveThreadEntryPath,
  threadFileContentType,
} from '../../../application/threads/thread-files-paths.ts';
import { HostFsLayoutPort } from '../../../domain/machine/host-fs-layout.port.ts';
import { MachineConfigPort } from '../../../domain/machine/machine-config.port.ts';
import { SourceLocationPort } from '../../../domain/source/source-location.port.ts';
import { RunHostUnknownException } from '../../../domain/source/source-path.error.ts';
import { SourceRegistryPort } from '../../../domain/source/source-registry.port.ts';
import { kindFromMediaType } from '../../../domain/thread/attachment.ts';
import { ThreadRepositoryPort } from '../../../domain/thread/thread-repository.port.ts';

export interface OrgThreadFileLinkPortDeps {
  threads: ThreadRepositoryPort;
  layout: HostFsLayoutPort;
  sources: SourceRegistryPort;
  sourceLocation: SourceLocationPort;
  machineConfig: MachineConfigPort;
  paths?: AgentSourcePathPort;
}

function insideRoot(abs: string, root: string): string | null {
  const rel = relative(root, abs);
  if (!rel || rel === '..' || rel.startsWith(`..${sep}`) || isAbsolute(rel)) {
    return null;
  }
  return rel.replaceAll(sep, '/');
}

export class OrgThreadFileLinkPort extends ThreadFileLinkPort {
  constructor(private readonly deps: OrgThreadFileLinkPortDeps) {
    super();
  }

  async link(scope: CapabilityScope, input: ThreadFileLinkInput): Promise<ThreadFileLinkRecord> {
    const absolute = resolve(input.path);
    const info = await stat(absolute).catch((error: unknown) => {
      const code = (error as { code?: string }).code;
      if (code === 'ENOENT' || code === 'ENOTDIR') {
        return undefined;
      }
      throw error;
    });
    if (!info?.isFile()) {
      throw new Error(`File not found: ${input.path}`);
    }
    const target = await this.resolveTarget(scope, absolute, input);
    if (target === null) {
      throw new Error(
        `Not linkable: ${input.path} is outside the thread dir and connected sources — attach it with mode "copy"`,
      );
    }
    const mediaType = threadFileContentType(basename(absolute));
    const meta = {
      name: basename(absolute),
      mediaType,
      kind: kindFromMediaType(mediaType),
      sizeBytes: info.size,
    };
    return target.source === 'thread'
      ? { ...target, ...meta, sourcePath: null, worktreePath: null }
      : { ...target, ...meta };
  }

  private async resolveTarget(
    scope: CapabilityScope,
    absolute: string,
    input: ThreadFileLinkInput,
  ): Promise<ThreadFileLinkTarget | null> {
    const { orgId, threadId } = scope;
    const threadDir = this.deps.layout.threadDir(orgId, threadId);
    const threadRel = insideRoot(absolute, threadDir);
    if (threadRel !== null && resolveThreadEntryPath(threadDir, threadRel) !== null) {
      return { source: 'thread', threadId, path: threadRel };
    }
    const resolved = await this.resolvedTarget(scope, absolute, input);
    if (resolved !== null) {
      return resolved;
    }
    const bound = await this.boundWorkspaceTarget(scope, absolute);
    if (bound !== null) {
      return bound;
    }
    return await this.scannedSourceTarget(scope, absolute);
  }

  private async resolvedTarget(
    scope: CapabilityScope,
    absolute: string,
    input: ThreadFileLinkInput,
  ): Promise<ThreadFileLinkTarget | null> {
    const paths = this.deps.paths;
    if (paths === undefined) {
      return null;
    }
    const hostId = requireRunHost(scope);
    const selector = input.worktreePath ?? input.sourcePath;
    let resolved: ResolvedSourcePathRef;
    try {
      resolved =
        selector === undefined
          ? await paths.resolvePath({
              orgId: scope.orgId,
              hostId,
              path: absolute,
              allow: 'source-or-worktree',
            })
          : await paths.resolvePath({
              orgId: scope.orgId,
              hostId,
              path: selector,
              allow: input.worktreePath === undefined ? 'source' : 'source-or-worktree',
            });
    } catch (err) {
      throw new Error(agentSourceErrorMessage(err, { path: selector ?? absolute }));
    }
    const root =
      resolved.kind === 'worktree' && resolved.worktree !== null
        ? resolved.worktree.path
        : resolved.sourcePath;
    const rel = insideRoot(absolute, root) ?? insideRoot(absolute, resolved.sourcePath);
    if (rel === null) {
      throw new Error(
        `Not linkable: ${input.path} is outside the source at ${resolved.sourcePath}`,
      );
    }
    return {
      source: 'project',
      projectId: resolved.sourceId,
      path: rel,
      ...(resolved.worktree !== null ? { worktreeId: resolved.worktree.id } : {}),
      sourcePath: resolved.sourcePath,
      worktreePath: resolved.worktree?.path ?? null,
    };
  }

  private async boundWorkspaceTarget(
    scope: CapabilityScope,
    absolute: string,
  ): Promise<ThreadFileLinkTarget | null> {
    const thread = await this.deps.threads.findById(scope.orgId, scope.threadId);
    const ref = thread?.workspaceRef;
    if (ref?.kind !== 'source' && ref?.kind !== 'worktree') {
      return null;
    }
    const location = await this.sourceLocationFor(
      scope,
      ref.sourceId,
      ref.kind === 'worktree' ? ref.worktreeId : undefined,
      ref.subpath,
    );
    if (location === null) {
      return null;
    }
    const rel = insideRoot(absolute, location.root);
    if (rel === null) {
      return null;
    }
    return {
      source: 'project',
      projectId: ref.sourceId,
      path: rel,
      ...(ref.kind === 'worktree' ? { worktreeId: ref.worktreeId } : {}),
      sourcePath: location.sourceRoot,
      worktreePath: location.worktreeRoot,
    };
  }

  private async scannedSourceTarget(
    scope: CapabilityScope,
    absolute: string,
  ): Promise<ThreadFileLinkTarget | null> {
    let best: { sourceId: string; root: string } | null = null;
    for (const source of await this.deps.sources.list(scope.orgId)) {
      const location = await this.sourceLocationFor(scope, source.id);
      if (location === null || !insideRoot(absolute, location.root)) {
        continue;
      }
      if (!best || location.root.length > best.root.length) {
        best = { sourceId: source.id, root: location.root };
      }
    }
    if (best === null) {
      return null;
    }
    const rel = insideRoot(absolute, best.root);
    return rel === null
      ? null
      : {
          source: 'project',
          projectId: best.sourceId,
          path: rel,
          sourcePath: best.root,
          worktreePath: null,
        };
  }

  private async sourceLocationFor(
    scope: CapabilityScope,
    sourceId: string,
    worktreeId?: string,
    subpath?: string,
  ): Promise<{ root: string; sourceRoot: string; worktreeRoot: string | null } | null> {
    const hostId = this.deps.machineConfig.get().id;
    try {
      const location = await this.deps.sourceLocation.resolve({
        orgId: scope.orgId,
        sourceId,
        hostId,
        ...(worktreeId !== undefined ? { worktreeId } : {}),
      });
      const sourceLocation =
        worktreeId === undefined
          ? location
          : await this.deps.sourceLocation.resolve({ orgId: scope.orgId, sourceId, hostId });
      const root = subpath ? join(location.absoluteRoot, subpath) : location.absoluteRoot;
      return {
        root: resolve(root),
        sourceRoot: resolve(sourceLocation.absoluteRoot),
        worktreeRoot: worktreeId === undefined ? null : resolve(location.absoluteRoot),
      };
    } catch {
      return null;
    }
  }
}

function requireRunHost(scope: CapabilityScope): string {
  const hostId = scope.hostId?.trim();
  if (!hostId) {
    throw new RunHostUnknownException();
  }
  return hostId;
}
