import type {
  WorkflowGraph,
  WorkflowNode,
  WorkflowPreflightWarning,
  WorkflowSpec,
} from '@harnesys/contracts';
import type { AgentRegistryPort } from '../../../domain/agent/agent-registry.port.ts';
import type { SourceRegistryPort } from '../../../domain/source/source-registry.port.ts';

interface ReferencePreflightInput {
  orgId: string;
  specs: readonly WorkflowSpec[];
  sources?: SourceRegistryPort;
  agents?: AgentRegistryPort;
}

function graphNodes(graph: WorkflowGraph, into: WorkflowNode[] = []): WorkflowNode[] {
  for (const node of graph.nodes) {
    into.push(node);
    if (node.type === 'parallel') {
      for (const branch of node.branches) {
        graphNodes(branch.graph, into);
      }
    } else if (node.type === 'foreach' || node.type === 'loop') {
      graphNodes(node.body, into);
    }
  }
  return into;
}

async function agentWarnings(input: {
  orgId: string;
  nodes: readonly WorkflowNode[];
  agents?: AgentRegistryPort;
}): Promise<WorkflowPreflightWarning[]> {
  if (input.agents === undefined) {
    return [];
  }
  const agentNodes = input.nodes.filter(
    (node): node is Extract<WorkflowNode, { type: 'agent' }> => node.type === 'agent',
  );
  if (agentNodes.length === 0) {
    return [];
  }
  const known = await input.agents.list(input.orgId);
  const knownIds = new Set(known.map((agent) => agent.id));
  const available = known.map((agent) => `${agent.id} (${agent.name})`).join(', ') || 'none';
  const warnings: WorkflowPreflightWarning[] = [];
  for (const node of agentNodes) {
    if (knownIds.has(node.agentId)) {
      continue;
    }
    warnings.push({
      code: 'agent_not_found',
      severity: 'error',
      nodeId: node.id,
      message: `agent not found: ${node.agentId} (node "${node.id}"; available agents: ${available})`,
    });
  }
  return warnings;
}

async function sourceWarnings(input: {
  orgId: string;
  nodes: readonly WorkflowNode[];
  sources?: SourceRegistryPort;
}): Promise<WorkflowPreflightWarning[]> {
  if (input.sources === undefined) {
    return [];
  }
  const refs = input.nodes.flatMap((node) => {
    if (node.type !== 'agent' && node.type !== 'script' && node.type !== 'foreach') {
      return [];
    }
    const workspace = node.workspace;
    if (workspace?.kind !== 'source' && workspace?.kind !== 'worktree') {
      return [];
    }
    return [{ nodeId: node.id, sourceId: workspace.sourceId, kind: workspace.kind }];
  });
  if (refs.length === 0) {
    return [];
  }
  const known = await input.sources.list(input.orgId);
  const knownIds = new Set(known.map((source) => source.id));
  const available = known.map((source) => `${source.id} (${source.name})`).join(', ') || 'none';
  const warnings: WorkflowPreflightWarning[] = [];
  for (const ref of refs) {
    if (knownIds.has(ref.sourceId)) {
      continue;
    }
    warnings.push({
      code: 'workspace_source_missing',
      severity: 'error',
      nodeId: ref.nodeId,
      message: `workspace ${ref.kind} source not found: ${ref.sourceId} (node "${ref.nodeId}"; available sources: ${available})`,
    });
  }
  return warnings;
}

/**
 * Org-aware preflight checks for static references that the pure spec
 * validator cannot resolve: agent ids and source/worktree workspace ids.
 */
export async function workflowReferencePreflightWarnings(
  input: ReferencePreflightInput,
): Promise<WorkflowPreflightWarning[]> {
  const nodes = input.specs.flatMap((spec) => graphNodes(spec.graph));
  const agents = await agentWarnings({
    orgId: input.orgId,
    nodes,
    ...(input.agents === undefined ? {} : { agents: input.agents }),
  });
  const sources = await sourceWarnings({
    orgId: input.orgId,
    nodes,
    ...(input.sources === undefined ? {} : { sources: input.sources }),
  });
  return [...agents, ...sources];
}
