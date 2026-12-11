import { join } from 'node:path';
import type { AgentSourceLevel } from '@harnesys/contracts';
import type { DelegatedAccessRequest, FileAccessPolicy } from 'harnesys';
import type {
  DelegatedAccessParent,
  DelegatedAccessRuntimeDeps,
  SourceGrants,
} from './delegated-run-access.ts';
import { runTargetFileAccess, withReadOnlyRoots } from './org-runtime-file-access.ts';

export async function childFileAccess(
  deps: DelegatedAccessRuntimeDeps,
  parent: DelegatedAccessParent,
  request: DelegatedAccessRequest,
  grants: SourceGrants,
  cwd: string,
  primaryKind: 'thread' | 'directory' | 'worktree' | 'source',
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
      runtime: { hostId, primaryDirectory: cwd, primaryKind, primaryAllows: true },
    },
  );
  const readOnlyRoots = await readOnlySourceRoots(deps, grants, hostId);
  return withReadOnlyRoots(intersectFileAccess(policy, parent.fileAccess), readOnlyRoots);
}

export function childPaths(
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

function unique(values: readonly string[]): string[] {
  return [...new Set(values)];
}
