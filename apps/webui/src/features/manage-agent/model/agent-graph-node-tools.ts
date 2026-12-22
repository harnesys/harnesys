import type { PackCatalogEntry } from '@harnesys/contracts';
import type { AgentCapabilitiesView } from '@harnesys/studio-shared';
import type { Node } from 'harnesys';
import {
  buildToolAllowlist,
  type ToolAllowlistPack,
  type ToolAllowlistRow,
} from './agent-tool-allowlist';
import type { AgentToolsDraft } from './agent-tools-payload';

export type GraphAgentToolsStatus = 'pending' | 'ready' | 'unsaved' | 'unavailable';

export interface GraphAgentTool {
  name: string;
  description: string;
  callable: boolean;
  unavailableReason: string | null;
  deferred: boolean;
  source: string;
}

export interface GraphAgentTools {
  status: GraphAgentToolsStatus;
  tools: GraphAgentTool[];
}

export type GraphToolSetMode = 'all' | 'selected' | 'none';

export interface ToolSetDrift {
  sameAsAgent: boolean;
  differsBy: number;
}

type GenerateNode = Extract<Node, { type: 'llm:generate' }>;

export const EXCLUDED_BY_AGENT_TOOLS =
  "Excluded from the agent's tools. Enable it in Capabilities → Tools.";

export function graphAgentToolsStatus(input: {
  agentId: string | null;
  pending: boolean;
  error: boolean;
}): GraphAgentToolsStatus {
  if (input.agentId === null) {
    return 'unsaved';
  }
  if (input.error) {
    return 'unavailable';
  }
  return input.pending ? 'pending' : 'ready';
}

export function graphAgentTools(input: {
  catalog: readonly PackCatalogEntry[];
  agentToolsDraft: AgentToolsDraft;
  view: AgentCapabilitiesView | undefined;
}): GraphAgentTool[] {
  const groups = buildToolAllowlist({
    catalog: input.catalog,
    capabilities: {},
    tools: input.agentToolsDraft,
    view: input.view,
  });
  return groups.flatMap((group) => group.tools.map((row) => agentTool(row, group)));
}

function agentTool(row: ToolAllowlistRow, group: ToolAllowlistPack): GraphAgentTool {
  let unavailableReason: string | null = null;
  if (!row.checked) {
    unavailableReason = row.locked && row.reason !== null ? row.reason : EXCLUDED_BY_AGENT_TOOLS;
  }
  return {
    name: row.name,
    description: row.description,
    callable: row.checked,
    unavailableReason,
    deferred: row.deferred,
    source: group.name,
  };
}

export function firstCallableTool(tools: readonly GraphAgentTool[]): string {
  return tools.find((tool) => tool.callable)?.name ?? '';
}

export function toolSetDrift(
  nodeTools: readonly string[] | undefined,
  tools: readonly GraphAgentTool[],
): ToolSetDrift {
  const callable = new Set(tools.filter((tool) => tool.callable).map((tool) => tool.name));
  if (nodeTools === undefined) {
    return { sameAsAgent: true, differsBy: 0 };
  }
  const effective = new Set(nodeTools.filter((name) => callable.has(name)));
  const differsBy = [...callable].filter((name) => !effective.has(name)).length;
  return { sameAsAgent: differsBy === 0, differsBy };
}

export function toolSetMode(tools: readonly string[] | undefined): GraphToolSetMode {
  if (tools === undefined) {
    return 'all';
  }
  return tools.length === 0 ? 'none' : 'selected';
}

export function withNodeTools(node: GenerateNode, tools: readonly string[] | undefined): Node {
  if (tools === undefined) {
    const { tools: current, ...rest } = node;
    return rest;
  }
  return { ...node, tools: [...tools] };
}

/** Value for a tool set mode; "selected" starts from every tool the agent can call. */
export function toolSetForMode(
  tools: readonly string[] | undefined,
  mode: GraphToolSetMode,
  callable: readonly string[],
): string[] | undefined {
  if (mode === 'all') {
    return undefined;
  }
  if (mode === 'none') {
    return [];
  }
  return tools === undefined ? [...callable] : [...tools];
}

/** Switches the tool set mode; "selected" starts from every tool the agent can call. */
export function withToolSetMode(
  node: GenerateNode,
  mode: GraphToolSetMode,
  callable: readonly string[],
): Node {
  return withNodeTools(node, toolSetForMode(node.tools, mode, callable));
}
