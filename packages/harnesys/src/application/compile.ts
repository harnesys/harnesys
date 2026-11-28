import type { AgentDefinition, AgentEdges, AgentNodes, Node } from '../domain/agent-definition.ts';
import type { Diagnostic } from '../domain/errors.ts';
import { codedRunError } from '../domain/errors.ts';
import type { Logger } from '../ports/logger.ts';
import { validateStructural } from './validate.ts';

const SPAWN_DEPRECATED_FIELDS = [
  'barrier',
  'concurrency',
  'maxConcurrency',
  'timeoutMs',
  'onTimeout',
] as const;
export interface Plan {
  nodes: AgentNodes;
  edgesByFrom: Map<string, AgentEdges>;
  order: string[];
}
interface NormalizedGraph {
  nodes: AgentNodes;
  diagnostics: Diagnostic[];
}
function normalizeSpawnNodes(nodes: AgentNodes): NormalizedGraph {
  const diagnostics: Diagnostic[] = [];
  let out: AgentNodes | undefined;
  for (const [id, node] of Object.entries(nodes)) {
    if (node.type !== 'control:spawn') {
      continue;
    }
    const rec = node as Record<string, unknown>;
    const removed = SPAWN_DEPRECATED_FIELDS.filter((field) => rec[field] !== undefined);
    if (removed.length === 0) {
      continue;
    }
    diagnostics.push({
      code: 'spawn_deprecated_field',
      severity: 'warning',
      path: `graph.nodes.${id}`,
      message: `spawn node "${id}" dropped deprecated fields [${removed.join(', ')}]: spawn children always run in background, each reports back into the thread when it settles; blocking knobs no longer exist`,
    });
    out ??= { ...nodes };
    const clean: Record<string, unknown> = { ...rec };
    for (const field of removed) {
      delete clean[field];
    }
    out[id] = clean as Node;
  }
  return { nodes: out ?? nodes, diagnostics };
}
export function compile(def: AgentDefinition): {
  plan: Plan;
  normalization: Diagnostic[];
  diagnostics: Diagnostic[];
} {
  const normalized = normalizeSpawnNodes(def.graph.nodes);
  const normalizedDef: AgentDefinition = {
    ...def,
    graph: { ...def.graph, nodes: normalized.nodes },
  };
  const diagnostics = [...normalized.diagnostics, ...validateStructural(normalizedDef)];
  const edgesByFrom = new Map<string, AgentEdges>();
  for (const e of def.graph.edges) {
    const arr = edgesByFrom.get(e.from);
    if (arr) {
      arr.push(e);
    } else {
      edgesByFrom.set(e.from, [e]);
    }
  }
  const plan: Plan = {
    nodes: normalized.nodes,
    edgesByFrom,
    order: Object.keys(normalized.nodes),
  };
  return { plan, normalization: normalized.diagnostics, diagnostics };
}
export function compileOrThrow(def: AgentDefinition, logger?: Logger): Plan {
  const { plan, normalization, diagnostics } = compile(def);
  const errors = diagnostics.filter((d) => d.severity === 'error');
  if (errors.length > 0) {
    throw codedRunError('agent_invalid', errors.map((d) => `${d.code}: ${d.message}`).join('; '));
  }
  for (const d of normalization) {
    logger?.warn(`[graph] ${d.code}: ${d.message}`);
  }
  return plan;
}
