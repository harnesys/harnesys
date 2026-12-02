import type { AgentSourceLevel } from '@harnesys/contracts';
import type { FileAccessPolicy, FileRuleInput } from 'harnesys';
import type { AgentRecord } from '../../domain/agent/agent.ts';
import type { AgentRegistryPort } from '../../domain/agent/agent-registry.port.ts';
import {
  derivedFileRules,
  type SharedSourceAccess,
} from '../../domain/file-access/derived-file-rules.ts';
import {
  createFileAccessPolicy,
  fileRuleInputsOf,
} from '../../domain/file-access/file-access-policy.factory.ts';
import { FileAccessRulePort } from '../../domain/file-access/file-access-rule.port.ts';
import { SourceLocationPort } from '../../domain/source/source-location.port.ts';
import { SourceRegistryPort } from '../../domain/source/source-registry.port.ts';

interface FileAccessRuntimeDeps {
  orgId: string;
  fileRules: FileAccessRulePort;
  sources: SourceRegistryPort;
  sourceLocation: SourceLocationPort;
}

interface FileAccessAgentDeps {
  agentRecordOf?: (agentId: string) => AgentRecord | undefined;
  agents?: Pick<AgentRegistryPort, 'findById'>;
}

interface PreparedTargetRef {
  agent: {
    id: string;
    sharedSourceIds: string[];
    sourceLevels: Record<string, AgentSourceLevel>;
  };
  paths: { threadDir: string };
  runtime: { hostId: string; primaryDirectory: string };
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
  });
}

export async function runTargetFileAccessForAgent(
  deps: FileAccessRuntimeDeps & FileAccessAgentDeps,
  prepared: PreparedTargetRef,
  agentId: string,
): Promise<FileAccessPolicy> {
  const record =
    deps.agentRecordOf === undefined
      ? await deps.agents?.findById(deps.orgId, agentId)
      : deps.agentRecordOf(agentId);
  if (record === undefined) {
    return runTargetFileAccess(deps, prepared);
  }
  return runTargetFileAccess(deps, {
    agent: {
      id: record.id,
      sharedSourceIds: record.sharedSourceIds,
      sourceLevels: record.sourceLevels,
    },
    paths: prepared.paths,
    runtime: prepared.runtime,
  });
}

async function derivedRulesOf(
  deps: FileAccessRuntimeDeps,
  prepared: PreparedTargetRef,
): Promise<FileRuleInput[]> {
  return derivedFileRules({
    workspaceRoot: await resolveRoot(
      deps,
      await workspaceSourceIdOf(deps),
      prepared.runtime.hostId,
    ),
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

async function workspaceSourceIdOf(deps: FileAccessRuntimeDeps): Promise<string | null> {
  return (await deps.sources.findManagedWorkspace(deps.orgId))?.id ?? null;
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
