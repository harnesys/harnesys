import type {
  AgentBundleAgent,
  AgentPresetBody,
  CatalogItem,
  PresetDetail,
  PresetKind,
  PresetOrigin,
} from '@harnesys/contracts';
import { ENTITY_COLOR_HEX, ENTITY_COLOR_NAMES, type EntityColorName } from '@harnesys/contracts';
import type { Agent } from '@/entities/agent';

export const PRESET_KIND_COLORS: Record<PresetKind, string> = {
  agent: '#6366f1',
  board: '#f59e0b',
};

export const PRESET_ORIGIN_COLORS: Record<PresetOrigin, string> = {
  system: '#10b981',
  user: '#6366f1',
  registry: '#a855f7',
};

export function presetColorHex(preset: PresetDetail): string {
  if (preset.kind === 'board') {
    return preset.body.color ?? PRESET_KIND_COLORS.board;
  }
  const color = preset.body.agent.config.color;
  return ENTITY_COLOR_HEX[colorNameOf(color) ?? fallbackPresetColor(preset.id)];
}

function colorNameOf(value: unknown): EntityColorName | null {
  return typeof value === 'string'
    ? (ENTITY_COLOR_NAMES.find((name) => name === value) ?? null)
    : null;
}

function fallbackPresetColor(id: string): EntityColorName {
  let hash = 0;
  for (const char of id) {
    hash = (hash * 31 + char.charCodeAt(0)) >>> 0;
  }
  return ENTITY_COLOR_NAMES[hash % ENTITY_COLOR_NAMES.length] ?? 'blue';
}

export function presetOriginLabel(origin: PresetOrigin): string {
  if (origin === 'system') {
    return 'System';
  }
  if (origin === 'user') {
    return 'Mine';
  }
  return 'Registry';
}

export function presetSlug(name: string): string {
  const slug = name
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return slug.length > 0 ? slug : 'preset';
}

export function localPresetId(name: string): string {
  return `local/${presetSlug(name)}`;
}

export function catalogRoleLabel(item: CatalogItem): string {
  if (item.kind === 'agent') {
    return item.role;
  }
  return `${item.statusCount} columns · ${item.ruleCount} rules`;
}

export function catalogSearchText(item: CatalogItem): string {
  const parts = [item.name, item.description ?? '', item.tags.join(' '), catalogRoleLabel(item)];
  return parts.join(' ').toLowerCase();
}

export function presetExcerpt(body: AgentPresetBody): string {
  const root = body.agent;
  const line = root.instructions
    .split('\n')
    .map((entry) => entry.replace(/^#+\s*/, '').trim())
    .find((entry) => entry !== '' && !entry.toLowerCase().startsWith(root.name.toLowerCase()));
  return line ?? root.role;
}

export function presetCapabilityNames(body: AgentPresetBody): string[] {
  const config = body.agent.config;
  for (const key of ['capabilitiesJson', 'packs', 'capabilities']) {
    const value = config[key];
    if (value !== null && typeof value === 'object' && !Array.isArray(value)) {
      return Object.keys(value);
    }
  }
  return [];
}

export function presetGraphSummary(body: AgentPresetBody): string {
  const graph = objectOf(body.agent.config.graphJson);
  const nodes = objectOf(graph?.nodes) ?? {};
  const edges = Array.isArray(graph?.edges) ? graph.edges : [];
  return `${Object.keys(nodes).length} nodes · ${edges.length} edges`;
}

export function presetBudgetMaxSteps(body: AgentPresetBody): string {
  const budget = objectOf(body.agent.config.budgetJson);
  return typeof budget?.maxSteps === 'number' ? String(budget.maxSteps) : '—';
}

export function presetSubagentCount(body: AgentPresetBody): number {
  const count = (node: AgentBundleAgent): number =>
    node.subagents.reduce((sum, child) => sum + 1 + count(child), 0);
  return count(body.agent);
}

export function presetBundledSkillNames(body: AgentPresetBody): string[] {
  return body.skills.map((skill) => skill.name);
}

export function presetMcpNames(body: AgentPresetBody): string[] {
  return [
    ...new Set([...body.agent.mcpServers, ...body.mcpServers.map((server) => server.serverId)]),
  ];
}

export function presetAgentColor(body: AgentPresetBody): string | null {
  return typeof body.agent.config.color === 'string' ? body.agent.config.color : null;
}

export function roleKeyForAgent(agent: Agent): string {
  return presetSlug(agent.role || agent.name);
}

export function objectOf(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}
