import { join } from 'node:path';
import type { AgentSourceLevel, RunEnvironment, ThreadKind } from '@harnesys/contracts';
import {
  codedRunError,
  type DelegatedAccess,
  type DelegatedAccessRequest,
  type DelegatedAccessResolver,
  type FileAccessPolicy,
  type ProcessJobTarget,
  type RuntimePromptContainer,
  type RuntimePromptInfo,
} from 'harnesys';
import { AgentRegistryPort } from '../../domain/agent/agent-registry.port.ts';
import {
  delegatedSourceGrants,
  type SourceGrantSet,
} from '../../domain/file-access/delegated-source-grants.ts';
import { FileAccessRulePort } from '../../domain/file-access/file-access-rule.port.ts';
import { HostFsLayoutPort } from '../../domain/machine/host-fs-layout.port.ts';
import { MachineConfigPort } from '../../domain/machine/machine-config.port.ts';
import { RepositoryWorktreePort } from '../../domain/source/repository-worktree.port.ts';
import { SourceLocationPort } from '../../domain/source/source-location.port.ts';
import { SourceRegistryPort } from '../../domain/source/source-registry.port.ts';
import type { ThreadRuntimeContext } from '../../domain/thread/thread-runtime-context.ts';
import {
  canonicalExistingDirectory,
  isInsideDirectory,
  type ResolvedWorkspaceRoot,
  resolveWorkspaceRoot,
  runTargetFileAccess,
  withReadOnlyRoots,
} from './org-runtime-file-access.ts';
import { type RuntimePromptDeps, runRuntimePromptInfo } from './runtime-prompt.ts';

export interface DelegatedAccessRuntimeDeps {
  orgId: string;
  agents: Pick<AgentRegistryPort, 'findById'>;
  sources: SourceRegistryPort;
  sourceLocation: SourceLocationPort;
  fileRules: FileAccessRulePort;
  layout: HostFsLayoutPort;
  machineConfig: MachineConfigPort;
  worktrees?: RepositoryWorktreePort;
  runtimePrompt?: RuntimePromptDeps;
}

export interface DelegatedAccessParent {
  agent: {
    id: string;
    sharedSourceIds: string[];
    sourceLevels: Record<string, AgentSourceLevel>;
  };
  paths: { cwd: string; threadDir: string };
  fileAccess: FileAccessPolicy;
  runtimeContext?: ThreadRuntimeContext;
  runtime?: RuntimePromptInfo;
  thread?: { id: string; kind: ThreadKind };
  process?: ProcessJobTarget;
  environment?: RunEnvironment;
}

interface SourceGrants {
  sourceIds: string[];
  sourceLevels: Record<string, AgentSourceLevel>;
}

interface PromptInput {
  agentId: string;
  grants: SourceGrants;
  cwd: string;
  workspace: ResolvedWorkspaceRoot | null;
  hostId: string;
}

const EMPTY_CHILD_GRANTS: SourceGrantSet = { sourceIds: [], sourceLevels: {} };

export function createDelegatedAccessResolver(
  deps: DelegatedAccessRuntimeDeps,
  parent: DelegatedAccessParent,
): DelegatedAccessResolver {
  return async (request) => resolveDelegatedAccess(deps, parent, request);
}

async function resolveDelegatedAccess(
  deps: DelegatedAccessRuntimeDeps,
  parent: DelegatedAccessParent,
  request: DelegatedAccessRequest,
): Promise<DelegatedAccess> {
  const hostId = deps.machineConfig.get().id;
  const grants = await resolveGrants(deps, parent, request);
  const workspace = await resolveWorkspaceRoot(
    deps,
    request.workspace,
    hostId,
    parent.paths.threadDir,
  );
  const parentCwd = canonicalExistingDirectory(parent.paths.cwd);
  const threadDir = canonicalExistingDirectory(parent.paths.threadDir);
  const cwd = workspace?.cwd ?? parentCwd;
  if (workspace !== null) {
    assertWorkspaceAllowed(parent, workspace, parentCwd, threadDir);
  }
  const writable =
    workspace === null || parent.fileAccess({ path: cwd, action: 'edit' }).decision === 'allow';
  const fileAccess = await childFileAccess(deps, parent, request, grants, cwd);
  const paths = workspace === null ? undefined : childPaths(parent, cwd, writable);
  const runtime = await childRuntimePrompt(deps, parent, {
    agentId: request.agent.id,
    grants,
    cwd,
    workspace,
    hostId,
  });
  return {
    fileAccess,
    ...(paths !== undefined ? { paths } : {}),
    ...(runtime !== undefined ? { runtime } : {}),
    ...(workspace !== null && parent.process !== undefined ? { process: parent.process } : {}),
    ...(grants.warnings.length > 0 ? { warnings: grants.warnings } : {}),
  };
}

async function resolveGrants(
  deps: DelegatedAccessRuntimeDeps,
  parent: DelegatedAccessParent,
  request: DelegatedAccessRequest,
): Promise<SourceGrants & { warnings: string[] }> {
  const child = await deps.agents.findById(deps.orgId, request.agent.id);
  const result = delegatedSourceGrants(
    { sourceIds: parent.agent.sharedSourceIds, sourceLevels: parent.agent.sourceLevels },
    child === undefined ? EMPTY_CHILD_GRANTS : childGrantsOf(child),
    {
      ...(request.sourceIds !== undefined ? { sourceIds: request.sourceIds } : {}),
      ...(request.sourceLevels !== undefined ? { sourceLevels: request.sourceLevels } : {}),
    },
  );
  if (!result.ok) {
    throw codedRunError(result.code, result.message);
  }
  return {
    sourceIds: result.sourceIds,
    sourceLevels: result.sourceLevels,
    warnings: result.warnings,
  };
}

function childGrantsOf(record: {
  sharedSourceIds: string[];
  sourceLevels: Record<string, AgentSourceLevel>;
}): SourceGrantSet {
  return { sourceIds: record.sharedSourceIds, sourceLevels: record.sourceLevels };
}

function assertWorkspaceAllowed(
  parent: DelegatedAccessParent,
  workspace: ResolvedWorkspaceRoot,
  parentCwd: string,
  threadDir: string,
): void {
  if (
    parent.process?.kind === 'container' &&
    !isInsideDirectory(workspace.cwd, parentCwd) &&
    !isInsideDirectory(workspace.cwd, threadDir)
  ) {
    throw codedRunError(
      'spawn_workspace_container_unsupported',
      `container-isolated parent cannot mount workspace override ${workspace.cwd}: v1 supports only its primary directory ${parentCwd} or thread directory ${threadDir}`,
    );
  }
  const gate = parent.fileAccess({ path: workspace.cwd, action: 'read' });
  if (isInsideDirectory(workspace.cwd, threadDir)) {
    if (gate.decision === 'deny') {
      throw codedRunError(
        'spawn_workspace_denied',
        `parent cannot read workspace override ${workspace.cwd}: ${gate.reason}`,
      );
    }
    return;
  }
  if (gate.decision !== 'allow') {
    throw codedRunError(
      'spawn_workspace_denied',
      gate.decision === 'deny'
        ? `parent cannot read workspace override ${workspace.cwd}: ${gate.reason}`
        : `parent cannot read workspace override ${workspace.cwd} without asking; use a path inside its allowed roots`,
    );
  }
}

async function childFileAccess(
  deps: DelegatedAccessRuntimeDeps,
  parent: DelegatedAccessParent,
  request: DelegatedAccessRequest,
  grants: SourceGrants,
  cwd: string,
): Promise<FileAccessPolicy> {
  const hostId = deps.machineConfig.get().id;
  const policy = await runTargetFileAccess(
    {
      orgId: deps.orgId,
      fileRules: deps.fileRules,
      sources: deps.sources,
      sourceLocation: deps.sourceLocation,
    },
    {
      agent: {
        id: request.agent.id,
        sharedSourceIds: grants.sourceIds,
        sourceLevels: grants.sourceLevels,
      },
      paths: { threadDir: parent.paths.threadDir },
      runtime: { hostId, primaryDirectory: cwd },
    },
  );
  const readOnlyRoots = await readOnlySourceRoots(deps, grants, hostId);
  return withReadOnlyRoots(intersectFileAccess(policy, parent.fileAccess), readOnlyRoots);
}

function childPaths(
  parent: DelegatedAccessParent,
  cwd: string,
  writable: boolean,
): { allow: string[]; write: string[]; cwd: string; threadDir: string } {
  return {
    allow: unique([join(parent.paths.threadDir, 'attachments'), cwd]),
    write: writable ? [cwd] : [],
    cwd,
    threadDir: parent.paths.threadDir,
  };
}

async function childRuntimePrompt(
  deps: DelegatedAccessRuntimeDeps,
  parent: DelegatedAccessParent,
  input: PromptInput,
): Promise<RuntimePromptInfo | undefined> {
  const changed =
    input.workspace !== null ||
    !sameGrantSet(
      { sourceIds: parent.agent.sharedSourceIds, sourceLevels: parent.agent.sourceLevels },
      input.grants,
    );
  if (!changed || deps.runtimePrompt === undefined) {
    return undefined;
  }
  return runRuntimePromptInfo(
    deps.runtimePrompt,
    promptTargetOf(parent, input),
    parent.environment,
    containerOf(parent),
  );
}

function promptTargetOf(parent: DelegatedAccessParent, input: PromptInput) {
  const context = parent.runtimeContext;
  const primaryKind = input.workspace?.primaryKind ?? context?.primaryKind ?? 'thread';
  const primarySource =
    input.workspace === null ? context?.primarySource : input.workspace.primarySource;
  const activeWorktree =
    input.workspace === null ? context?.activeWorktree : input.workspace.activeWorktree;
  return {
    agent: { id: input.agentId, sharedSourceIds: input.grants.sourceIds },
    ...(parent.thread !== undefined ? { thread: parent.thread } : {}),
    runtime: {
      hostId: input.hostId,
      primaryDirectory: input.cwd,
      primaryKind,
      threadDir: parent.paths.threadDir,
      ...(primarySource !== undefined ? { primarySource } : {}),
      ...(activeWorktree !== undefined ? { activeWorktree } : {}),
    },
  };
}

function containerOf(parent: DelegatedAccessParent): RuntimePromptContainer | undefined {
  return parent.runtime?.host?.container ?? undefined;
}

function sameGrantSet(parent: SourceGrants, grants: SourceGrants): boolean {
  const left = unique(parent.sourceIds);
  const right = unique(grants.sourceIds);
  if (left.length !== right.length) {
    return false;
  }
  const rightSet = new Set(right);
  for (const id of left) {
    if (
      !rightSet.has(id) ||
      (parent.sourceLevels[id] ?? 'edit') !== (grants.sourceLevels[id] ?? 'edit')
    ) {
      return false;
    }
  }
  return true;
}

function unique(values: readonly string[]): string[] {
  return [...new Set(values)];
}

function intersectFileAccess(child: FileAccessPolicy, parent: FileAccessPolicy): FileAccessPolicy {
  return (request) => {
    const childGate = child(request);
    const parentGate = parent(request);
    if (childGate.decision === 'deny') {
      return childGate;
    }
    if (parentGate.decision === 'deny') {
      return parentGate;
    }
    if (childGate.decision === 'allow' && parentGate.decision === 'allow') {
      return childGate;
    }
    if (childGate.decision === 'allow' && parentGate.decision === 'ask') {
      return {
        decision: 'deny',
        reason: `parent access to ${request.path} requires a user ask, which a delegate cannot make`,
      };
    }
    return childGate.decision === 'ask' ? childGate : parentGate;
  };
}

async function readOnlySourceRoots(
  deps: Pick<DelegatedAccessRuntimeDeps, 'orgId' | 'sourceLocation'>,
  grants: { sourceIds: string[]; sourceLevels: Record<string, AgentSourceLevel> },
  hostId: string,
): Promise<string[]> {
  const roots: string[] = [];
  for (const sourceId of grants.sourceIds) {
    if ((grants.sourceLevels[sourceId] ?? 'edit') !== 'read') {
      continue;
    }
    try {
      const location = await deps.sourceLocation.resolve({
        orgId: deps.orgId,
        sourceId,
        hostId,
      });
      roots.push(location.absoluteRoot);
    } catch {}
  }
  return roots;
}
