import {
  AGENT_PRESET_MAX_AGENTS,
  AGENT_PRESET_MAX_BYTES,
  AGENT_PRESET_MAX_DEPTH,
  type AgentBundleAgent,
  type AgentBundleSkill,
  type AgentPresetBody,
  isForbiddenEvalLabConfigKey,
} from '@harnesys/contracts';
import { AgentValidationException } from './agent.error.ts';

export interface BundleAgentEntry {
  node: AgentBundleAgent;
  path: string;
  depth: number;
}

export function bundleAgentEntries(root: AgentBundleAgent): BundleAgentEntry[] {
  const entries: BundleAgentEntry[] = [];
  const visit = (node: AgentBundleAgent, path: string, depth: number): void => {
    if (depth > AGENT_PRESET_MAX_DEPTH) {
      throw new AgentValidationException(
        `agent bundle exceeds max depth ${AGENT_PRESET_MAX_DEPTH}`,
      );
    }
    if (entries.length >= AGENT_PRESET_MAX_AGENTS) {
      throw new AgentValidationException(
        `agent bundle exceeds max agents ${AGENT_PRESET_MAX_AGENTS}`,
      );
    }
    entries.push({ node, path, depth });
    for (const child of node.subagents) {
      visit(child, `${path} / ${child.name}`, depth + 1);
    }
  };
  visit(root, root.name, 0);
  return entries;
}

export function bundleConfigForExport(config: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(config)) {
    if (isForbiddenEvalLabConfigKey(key)) {
      continue;
    }
    out[key] = value;
  }
  return out;
}

export function bundleSkillNamesOf(node: AgentBundleAgent): string[] {
  const names = new Set(node.skills);
  addModeSkillNames(node.config.modesJson, names);
  return [...names];
}

function addModeSkillNames(modes: unknown, names: Set<string>): void {
  if (!Array.isArray(modes)) {
    return;
  }
  for (const mode of modes) {
    if (!mode || typeof mode !== 'object' || Array.isArray(mode)) {
      continue;
    }
    const skills = (mode as { skills?: unknown }).skills;
    if (!Array.isArray(skills)) {
      continue;
    }
    for (const skill of skills) {
      if (typeof skill === 'string' && skill.length > 0) {
        names.add(skill);
      }
    }
  }
}

export function bundledSkillOf(
  bundle: AgentPresetBody,
  name: string,
): AgentBundleSkill | undefined {
  return bundle.skills.find((skill) => skill.name === name);
}

export function assertBundleSize(bundle: AgentPresetBody): void {
  const bytes = JSON.stringify(bundle).length;
  if (bytes > AGENT_PRESET_MAX_BYTES) {
    throw new AgentValidationException('agent bundle exceeds the size limit', {
      bytes,
      limit: AGENT_PRESET_MAX_BYTES,
    });
  }
}

export function localModeIdsOfBundleNode(node: AgentBundleAgent): Set<string> {
  const ids = new Set<string>();
  const modes = node.config.modesJson;
  if (!Array.isArray(modes)) {
    return ids;
  }
  for (const mode of modes) {
    if (mode && typeof mode === 'object' && !Array.isArray(mode)) {
      const id = (mode as { id?: unknown }).id;
      if (typeof id === 'string') {
        ids.add(id);
      }
    }
  }
  return ids;
}

export function hookAgentIdsOf(node: AgentBundleAgent): string[] {
  const ids: string[] = [];
  for (const hook of node.hooks) {
    if (hook.handler.type === 'agent' && hook.handler.agentId !== undefined) {
      ids.push(hook.handler.agentId);
    }
  }
  return ids;
}

export function referencedMcpServersOf(node: AgentBundleAgent): string[] {
  const names = new Set(node.mcpServers);
  for (const hook of node.hooks) {
    if (hook.handler.type === 'mcp_tool') {
      names.add(hook.handler.server);
    }
  }
  return [...names];
}
