import { realpathSync, statSync } from 'node:fs';
import { isAbsolute, join, relative, resolve, sep } from 'node:path';
import type { AgentSourceLevel, WorkspaceRef } from '@harnesys/contracts';
import { codedRunError, type FileAccessPolicy, type FileRuleInput } from 'harnesys';
import { workspaceProtectedRoots } from '../../application/threads/resolve-run-environment.ts';
import {
  derivedFileRules,
  type SharedSourceAccess,
} from '../../domain/file-access/derived-file-rules.ts';
import {
  createFileAccessPolicy,
  fileRuleInputsOf,
} from '../../domain/file-access/file-access-policy.factory.ts';
import { FileAccessRulePort } from '../../domain/file-access/file-access-rule.port.ts';
import { HostFsLayoutPort } from '../../domain/machine/host-fs-layout.port.ts';
import { RepositoryWorktreePort } from '../../domain/source/repository-worktree.port.ts';
import { SourceLocationPort } from '../../domain/source/source-location.port.ts';
import { SourceRegistryPort } from '../../domain/source/source-registry.port.ts';
import { assertFolderAllowed, assertRelativeSubpath } from '../../domain/thread/run-environment.ts';

interface FileAccessRuntimeDeps {
  orgId: string;
  fileRules: FileAccessRulePort;
  sources: SourceRegistryPort;
  sourceLocation: SourceLocationPort;
}

interface PreparedTargetRef {
  agent: {
    id: string;
    sharedSourceIds: string[];
    sourceLevels: Record<string, AgentSourceLevel>;
  };
  paths: { threadDir: string };
  runtime: {
    hostId: string;
    primaryDirectory: string;
    primaryKind: 'thread' | 'directory' | 'worktree' | 'source';
    primaryAllows?: boolean;
  };
}

interface WorkspaceRootDeps {
  orgId: string;
  sources: SourceRegistryPort;
  sourceLocation: SourceLocationPort;
  worktrees?: RepositoryWorktreePort;
  layout: HostFsLayoutPort;
}

export interface ResolvedWorkspaceRoot {
  cwd: string;
  primaryKind: 'thread' | 'directory' | 'worktree' | 'source';
  primarySource?: { sourceId: string; name: string; kind: 'git' | 'folder' };
  activeWorktree?: { worktreeId: string; sourceId: string; hostId: string; root: string };
}

export async function runTargetFileAccess(
  deps: FileAccessRuntimeDeps,
  prepared: PreparedTargetRef,
): Promise<FileAccessPolicy> {
  const declared = fileRuleInputsOf(
    await deps.fileRules.listForAgent(deps.orgId, prepared.agent.id),
  );
  return createFileAccessPolicy({
    rules: [...declared, ...(await derivedRulesOf(deps, prepared))],
    hostId: prepared.runtime.hostId,
    agentId: prepared.agent.id,
    primaryDirectory: prepared.runtime.primaryDirectory,
    primaryAllows: prepared.runtime.primaryAllows ?? prepared.runtime.primaryKind !== 'directory',
  });
}
export async function resolveWorkspaceRoot(
  deps: WorkspaceRootDeps,
  raw: WorkspaceRef | undefined,
  hostId: string,
  threadDir: string,
): Promise<ResolvedWorkspaceRoot | null> {
  if (raw === undefined || raw.kind === 'inherit') {
    return null;
  }
  if (raw.kind === 'thread') {
    return {
      cwd: canonicalExistingDirectory(threadDir),
      primaryKind: 'thread',
    };
  }
  if (raw.kind === 'folder') {
    if (raw.hostId !== undefined && raw.hostId !== hostId) {
      throw codedWorkspaceError(
        'spawn_workspace_denied',
        `workspace folder host ${raw.hostId} is not this worker host ${hostId}`,
      );
    }
    if (!isAbsolute(raw.path)) {
      throw codedWorkspaceError(
        'spawn_workspace_invalid',
        `workspace folder must be absolute: ${raw.path}`,
      );
    }
    return {
      cwd: canonicalWorkspaceDirectory(deps, raw.path, 'spawn_workspace_invalid'),
      primaryKind: 'directory',
    };
  }
  const record = await deps.sources.findById(deps.orgId, raw.sourceId);
  if (!record) {
    throw codedWorkspaceError(
      'spawn_workspace_invalid',
      `workspace source not found: ${raw.sourceId}`,
    );
  }
  if (raw.subpath !== undefined) {
    assertRelativeSubpathSafe(raw.subpath);
  }
  if (raw.kind === 'worktree') {
    return resolveWorktreeRoot(deps, raw, hostId);
  }
  const location = await sourceRoot(deps, raw.sourceId, hostId);
  return {
    cwd: resolveSubpathRoot(deps, location, raw.subpath),
    primaryKind: 'source',
    primarySource: {
      sourceId: raw.sourceId,
      name: record.name,
      kind: record.vcs != null ? 'git' : 'folder',
    },
  };
}

async function resolveWorktreeRoot(
  deps: WorkspaceRootDeps,
  raw: Extract<WorkspaceRef, { kind: 'worktree' }>,
  hostId: string,
): Promise<ResolvedWorkspaceRoot> {
  if (deps.worktrees === undefined) {
    throw codedWorkspaceError(
      'spawn_workspace_invalid',
      `worktree workspace is unavailable on this host: ${raw.worktreeId}`,
    );
  }
  const worktree = await deps.worktrees.findById(deps.orgId, raw.worktreeId);
  if (!worktree || worktree.sourceId !== raw.sourceId) {
    throw codedWorkspaceError(
      'spawn_workspace_invalid',
      `workspace worktree not found: ${raw.worktreeId}`,
    );
  }
  if (worktree.state !== 'ready') {
    throw codedWorkspaceError(
      'spawn_workspace_invalid',
      `workspace worktree ${raw.worktreeId} is not ready: ${worktree.state}`,
    );
  }
  if (worktree.hostId !== hostId) {
    throw codedWorkspaceError(
      'spawn_workspace_denied',
      `workspace worktree ${raw.worktreeId} belongs to host ${worktree.hostId}, not ${hostId}`,
    );
  }
  const location = await sourceRoot(deps, raw.sourceId, hostId, raw.worktreeId);
  return {
    cwd: resolveSubpathRoot(deps, location, raw.subpath),
    primaryKind: 'worktree',
    activeWorktree: {
      worktreeId: raw.worktreeId,
      sourceId: raw.sourceId,
      hostId,
      root: location,
    },
  };
}

async function sourceRoot(
  deps: WorkspaceRootDeps,
  sourceId: string,
  hostId: string,
  worktreeId?: string,
): Promise<string> {
  try {
    const location = await deps.sourceLocation.resolve({
      orgId: deps.orgId,
      sourceId,
      hostId,
      ...(worktreeId !== undefined ? { worktreeId } : {}),
    });
    return location.absoluteRoot;
  } catch (err) {
    throw codedWorkspaceError(
      'spawn_workspace_invalid',
      `workspace source root is unavailable: ${err instanceof Error ? err.message : String(err)}`,
    );
  }
}

function assertRelativeSubpathSafe(subpath: string): void {
  try {
    assertRelativeSubpath(subpath);
  } catch (err) {
    throw codedWorkspaceError(
      'spawn_workspace_invalid',
      err instanceof Error ? err.message : String(err),
    );
  }
}

function resolveSubpathRoot(
  deps: WorkspaceRootDeps,
  location: string,
  subpath: string | undefined,
): string {
  const cwd = canonicalWorkspaceDirectory(
    deps,
    subpath === undefined ? location : join(location, subpath),
    'spawn_workspace_invalid',
    false,
  );
  if (!isInsideDirectory(cwd, canonicalExistingDirectory(location))) {
    throw codedWorkspaceError(
      'spawn_workspace_denied',
      `workspace subpath resolves outside its source root: ${cwd}`,
    );
  }
  return cwd;
}

function canonicalWorkspaceDirectory(
  deps: { orgId: string; layout: HostFsLayoutPort },
  path: string,
  code: string,
  checkProtectedRoots = true,
): string {
  let real: string;
  try {
    real = realpathSync(path);
  } catch {
    throw codedWorkspaceError(code, `workspace folder does not exist: ${path}`);
  }
  let directory = false;
  try {
    directory = statSync(real).isDirectory();
  } catch {
    directory = false;
  }
  if (!directory) {
    throw codedWorkspaceError(code, `workspace folder is not a directory: ${path}`);
  }
  if (!checkProtectedRoots) {
    return real;
  }
  try {
    assertFolderAllowed(workspaceProtectedRoots(deps.layout, deps.orgId), real);
  } catch (err) {
    throw codedWorkspaceError(
      'spawn_workspace_denied',
      err instanceof Error ? err.message : String(err),
    );
  }
  return real;
}

export function canonicalExistingDirectory(path: string): string {
  try {
    return realpathSync(path);
  } catch {
    return resolve(path);
  }
}

export function isInsideDirectory(path: string, root: string): boolean {
  const rel = relative(root, path);
  return rel === '' || (rel !== '..' && !rel.startsWith(`..${sep}`) && !isAbsolute(rel));
}

export function withReadOnlyRoots(
  policy: FileAccessPolicy,
  readOnlyRoots: readonly string[],
): FileAccessPolicy {
  if (readOnlyRoots.length === 0) {
    return policy;
  }
  return (request) => {
    if (
      request.action === 'edit' &&
      readOnlyRoots.some((root) => isInsideDirectory(request.path, root))
    ) {
      return {
        decision: 'deny',
        reason: `shared source under ${request.path} is read-only for this delegate`,
      };
    }
    return policy(request);
  };
}

function codedWorkspaceError(code: string, message: string): Error {
  return codedRunError(code, message);
}

async function derivedRulesOf(
  deps: FileAccessRuntimeDeps,
  prepared: PreparedTargetRef,
): Promise<FileRuleInput[]> {
  const primary = prepared.runtime.primaryKind;
  return derivedFileRules({
    // The run root is the node/thread workspace; do not grant the org default
    // source implicitly when a run is anchored to another source/worktree.
    workspaceRoot:
      primary === 'source' || primary === 'worktree' ? prepared.runtime.primaryDirectory : null,
    sharedSources: await sharedSourceAccessOf(deps, prepared),
    threadDir: prepared.paths.threadDir,
    agentId: prepared.agent.id,
    hostId: prepared.runtime.hostId,
  });
}

async function sharedSourceAccessOf(
  deps: FileAccessRuntimeDeps,
  prepared: PreparedTargetRef,
): Promise<SharedSourceAccess[]> {
  const out: SharedSourceAccess[] = [];
  for (const sourceId of prepared.agent.sharedSourceIds) {
    const root = await resolveRoot(deps, sourceId, prepared.runtime.hostId);
    if (root === null) {
      continue;
    }
    out.push({
      sourceId,
      root,
      level: prepared.agent.sourceLevels[sourceId] ?? 'edit',
    });
  }
  return out;
}

async function resolveRoot(
  deps: FileAccessRuntimeDeps,
  sourceId: string | null,
  hostId: string,
): Promise<string | null> {
  if (sourceId === null) {
    return null;
  }
  try {
    const location = await deps.sourceLocation.resolve({ orgId: deps.orgId, sourceId, hostId });
    return location.absoluteRoot;
  } catch {
    return null;
  }
}
