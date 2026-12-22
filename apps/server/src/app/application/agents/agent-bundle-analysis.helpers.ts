import type {
  AgentBundleDependencyAction,
  AgentBundleDependencyStatus,
  AgentBundleSummary,
  AgentPresetBody,
} from '@harnesys/contracts';
import type { BundleAgentEntry } from '../../domain/agent/agent-bundle.ts';
import { hookAgentIdsOf } from '../../domain/agent/agent-bundle.ts';
import type { OrgSkillFiles } from '../../domain/skills/org-skills.port.ts';

export interface StatusPatch {
  status: AgentBundleDependencyStatus;
  action: AgentBundleDependencyAction;
  detail?: string;
}

export function ok(action: AgentBundleDependencyAction, detail?: string): StatusPatch {
  return { status: 'ready', action, ...(detail !== undefined ? { detail } : {}) };
}

export function missing(action: AgentBundleDependencyAction, detail?: string): StatusPatch {
  return { status: 'missing', action, ...(detail !== undefined ? { detail } : {}) };
}

export function conflict(action: AgentBundleDependencyAction, detail?: string): StatusPatch {
  return { status: 'conflict', action, ...(detail !== undefined ? { detail } : {}) };
}

export function sameSkillFiles(
  left: OrgSkillFiles,
  right: { files: Array<{ path: string; content: string }> },
): boolean {
  if (left.files.length !== right.files.length) {
    return false;
  }
  const sortedLeft = [...left.files].sort((a, b) => a.path.localeCompare(b.path));
  const sortedRight = [...right.files].sort((a, b) => a.path.localeCompare(b.path));
  return sortedLeft.every(
    (file, index) =>
      file.path === sortedRight[index]?.path && file.content === sortedRight[index]?.content,
  );
}

export function hookWarnings(entries: readonly BundleAgentEntry[]): string[] {
  const ids = new Set(
    entries.map((entry) => entry.node.sourceAgentId).filter((id): id is string => id !== undefined),
  );
  const warnings: string[] = [];
  for (const entry of entries) {
    for (const agentId of hookAgentIdsOf(entry.node)) {
      if (!ids.has(agentId)) {
        warnings.push(
          `Hook on "${entry.path}" references an agent outside this bundle (${agentId}); it will be dropped on import.`,
        );
      }
    }
  }
  return warnings;
}

export function bundleSummary(
  bundle: AgentPresetBody,
  entries: readonly BundleAgentEntry[],
): AgentBundleSummary {
  return {
    name: bundle.agent.name,
    role: bundle.agent.role,
    agentCount: entries.length,
    subagentCount: Math.max(0, entries.length - 1),
    bundledSkillCount: bundle.skills.length,
    mcpDefinitionCount: bundle.mcpServers.length,
    hookCount: entries.reduce((sum, entry) => sum + entry.node.hooks.length, 0),
  };
}
