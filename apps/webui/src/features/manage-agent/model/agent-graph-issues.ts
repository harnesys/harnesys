import type { Diagnostic } from 'harnesys';
import { validateStructural } from 'harnesys/validate';
import type { StudioGraphDocument } from './agent-graph-document';

const GRAPH_PATH_PREFIX = 'graph.';
const STUDIO_DEFINITION_ID = 'studio';
const STUDIO_PROMPTS = { main: { instructions: '' } };
const DYNAMIC_SOURCES_ARE_STANDARD = ['spawn_targets_dynamic', 'map_items_dynamic'];
export interface GraphIssue extends Diagnostic {
  nodeId?: string;
  edgeIndex?: number;
}
export function graphIssues(doc: StudioGraphDocument): GraphIssue[] {
  let raw: Diagnostic[];
  try {
    raw = validateStructural({
      id: STUDIO_DEFINITION_ID,
      prompts: STUDIO_PROMPTS,
      graph: { nodes: doc.nodes, edges: doc.edges },
    });
  } catch (error) {
    return [
      {
        code: 'graph_unreadable',
        severity: 'error',
        message: error instanceof Error ? error.message : 'Graph could not be validated',
      },
    ];
  }
  return raw
    .filter(
      (item) =>
        item.path?.startsWith(GRAPH_PATH_PREFIX) &&
        !DYNAMIC_SOURCES_ARE_STANDARD.includes(item.code),
    )
    .map((item) => toIssue(item, Object.keys(doc.nodes)));
}
const EDGE_PATH = /^graph\.edges\[(\d+)\](\.|$)/;
const EDGE_FROM_PATH = /^graph\.edges\.from:(.+)$/;
function toIssue(diagnostic: Diagnostic, nodeIds: string[]): GraphIssue {
  const path = diagnostic.path ?? '';
  const nodeId = nodeIds.find(
    (id) => path === `graph.nodes.${id}` || path.startsWith(`graph.nodes.${id}.`),
  );
  if (nodeId !== undefined) {
    return { ...diagnostic, nodeId };
  }
  const edge = EDGE_PATH.exec(path);
  if (edge) {
    return { ...diagnostic, edgeIndex: Number(edge[1]) };
  }
  const from = EDGE_FROM_PATH.exec(path);
  if (from) {
    return { ...diagnostic, nodeId: from[1] };
  }
  return diagnostic;
}
const SEVERITY_ORDER: Record<'error' | 'warning', number> = { error: 0, warning: 1 };
export function sortIssues(issues: GraphIssue[]): GraphIssue[] {
  return [...issues].sort((a, b) => SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity]);
}
export function graphErrorCount(doc: StudioGraphDocument): number {
  return graphIssues(doc).filter((issue) => issue.severity === 'error').length;
}
export function graphSaveBlockReason(doc: StudioGraphDocument): string | null {
  const count = graphErrorCount(doc);
  return count === 0
    ? null
    : `Fix ${count} graph ${count === 1 ? 'error' : 'errors'} before saving`;
}
