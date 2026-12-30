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
import { childFileAccess, childPaths } from './delegated-run-child-access.ts';
import {
  canonicalExistingDirectory,
  isInsideDirectory,
  type ResolvedWorkspaceRoot,
  resolveWorkspaceRoot,
} from './org-runtime-file-access.ts';
import {
  type RuntimePromptDeps,
  runRuntimePromptInfo,
  withOsSandboxPrompt,
} from './runtime-prompt.ts';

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
  refreshFileAccess?: () => Promise<FileAccessPolicy>;
  runtimeContext?: ThreadRuntimeContext;
  runtime?: RuntimePromptInfo;
  thread?: { id: string; kind: ThreadKind };
  process?: ProcessJobTarget;
  environment?: RunEnvironment;
}

export interface SourceGrants {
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
  const freshParent = await refreshParentFileAccess(parent);
  if (workspace !== null) {
    assertWorkspaceAllowed(freshParent, workspace, parentCwd, threadDir);
  }
  const writable =
    workspace === null ||
    freshParent.fileAccess({ path: cwd, action: 'edit' }).decision === 'allow';
  const fileAccess = await childFileAccess(deps, {
    parent: freshParent,
    request,
    grants,
    cwd,
    primaryKind: workspace?.primaryKind ?? parent.runtimeContext?.primaryKind ?? 'thread',
  });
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

async function refreshParentFileAccess(
  parent: DelegatedAccessParent,
): Promise<DelegatedAccessParent> {
  if (parent.refreshFileAccess === undefined) {
    return parent;
  }
  try {
    const fileAccess = await parent.refreshFileAccess();
    return { ...parent, fileAccess };
  } catch {
    return parent;
  }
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
  const workspaceCwd = canonicalExistingDirectory(workspace.cwd);
  const canonicalParentCwd = canonicalExistingDirectory(parentCwd);
  const canonicalThreadDir = canonicalExistingDirectory(threadDir);
  if (
    parent.process?.kind === 'container' &&
    !isInsideDirectory(workspaceCwd, canonicalParentCwd) &&
    !isInsideDirectory(workspaceCwd, canonicalThreadDir)
  ) {
    throw codedRunError(
      'spawn_workspace_container_unsupported',
      `container-isolated parent cannot mount workspace override ${workspaceCwd}: v1 supports only its primary directory ${canonicalParentCwd} or thread directory ${canonicalThreadDir}`,
    );
  }
  const gate = parent.fileAccess({ path: workspaceCwd, action: 'read' });
  if (isInsideDirectory(workspaceCwd, canonicalThreadDir)) {
    if (gate.decision === 'deny') {
      throw codedRunError(
        'spawn_workspace_denied',
        `parent cannot read workspace override ${workspaceCwd}: ${gate.reason}`,
      );
    }
    return;
  }
  if (gate.decision === 'deny') {
    throw codedRunError(
      'spawn_workspace_denied',
      `parent cannot read workspace override ${workspaceCwd}: ${gate.reason}`,
    );
  }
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
  const info = await runRuntimePromptInfo(
    deps.runtimePrompt,
    promptTargetOf(parent, input),
    parent.environment,
    containerOf(parent),
  );
  if (parent.runtime === undefined) {
    return info;
  }
  return withOsSandboxPrompt(
    info,
    parent.runtime.osSandbox === undefined
      ? { mode: 'off' }
      : { mode: 'os', network: parent.runtime.osSandbox.network },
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
