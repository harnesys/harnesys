import { WORKFLOW_NODE_TYPES, type WorkflowValidationIssue } from '@harnesys/contracts';
import { addValidationIssue, type IssuePath } from './validation-utils.ts';

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function addIssue(
  issues: WorkflowValidationIssue[],
  input: {
    path: IssuePath;
    code: string;
    message: string;
    nodeId?: string;
    severity?: 'error' | 'warning';
    action?: string;
  },
): void {
  addValidationIssue(issues, input);
}

const ALLOWED_NODE_TYPES = WORKFLOW_NODE_TYPES.join(', ');

export function handlesOfRawNode(node: unknown): Set<string> | null {
  if (!isRecord(node) || typeof node.type !== 'string') {
    return null;
  }
  switch (node.type) {
    case 'start':
      return new Set(['out']);
    case 'end':
      return new Set();
    case 'branch': {
      const handles = new Set(['default']);
      if (Array.isArray(node.cases)) {
        for (const entry of node.cases) {
          if (isRecord(entry) && typeof entry.id === 'string') {
            handles.add(`case:${entry.id}`);
          }
        }
      }
      return handles;
    }
    case 'foreach':
      return new Set(['done', 'empty', 'error']);
    case 'loop':
      return new Set(['done', 'exhausted', 'error']);
    case 'parallel':
      return new Set(['done', 'error']);
    default:
      return new Set(['out', 'error']);
  }
}

function checkRawBranchCases(
  node: Record<string, unknown>,
  nodeId: string,
  basePath: IssuePath,
  issues: WorkflowValidationIssue[],
): void {
  if (!Array.isArray(node.cases)) {
    return;
  }
  const seen = new Set<string>();
  for (const [index, entry] of node.cases.entries()) {
    if (!isRecord(entry) || typeof entry.id !== 'string') {
      continue;
    }
    if (seen.has(entry.id)) {
      addIssue(issues, {
        path: [...basePath, 'cases', index, 'id'],
        code: 'duplicate_branch_case',
        message: `branch "${nodeId}" has duplicate case id "${entry.id}"`,
        nodeId,
      });
    }
    seen.add(entry.id);
  }
}

function checkRawParallelBranches(
  node: Record<string, unknown>,
  nodeId: string,
  basePath: IssuePath,
  issues: WorkflowValidationIssue[],
): void {
  if (!Array.isArray(node.branches)) {
    return;
  }
  const seen = new Set<string>();
  for (const [index, branch] of node.branches.entries()) {
    if (!isRecord(branch)) {
      continue;
    }
    if (typeof branch.id === 'string') {
      if (seen.has(branch.id)) {
        addIssue(issues, {
          path: [...basePath, 'branches', index, 'id'],
          code: 'duplicate_parallel_branch',
          message: `parallel "${nodeId}" has duplicate branch id "${branch.id}"`,
          nodeId,
        });
      }
      seen.add(branch.id);
    }
    if (isRecord(branch.graph)) {
      validateRawGraph(branch.graph, [...basePath, 'branches', index, 'graph'], issues);
    }
  }
}

function validateRawGraph(
  graph: Record<string, unknown>,
  basePath: IssuePath,
  issues: WorkflowValidationIssue[],
): void {
  const nodes = graph.nodes;
  if (!Array.isArray(nodes)) {
    return;
  }
  const byId = new Map<string, { node: Record<string, unknown>; index: number }>();
  let startCount = 0;
  let endCount = 0;
  for (const [index, value] of nodes.entries()) {
    const nodePath: IssuePath = [...basePath, 'nodes', index];
    if (!isRecord(value)) {
      addIssue(issues, {
        path: nodePath,
        code: 'schema_invalid',
        message: `node at index ${index} must be a JSON object with string id and type`,
        action: `Replace node index ${index} with an object such as {"id":"step","type":"agent","agentId":"<uuid>","prompt":"..."}. Allowed types: ${ALLOWED_NODE_TYPES}.`,
      });
      continue;
    }
    if (typeof value.type !== 'string' || value.type.length === 0) {
      addIssue(issues, {
        path: [...nodePath, 'type'],
        code: 'schema_invalid',
        message: `node ${typeof value.id === 'string' ? `"${value.id}"` : `at index ${index}`} is missing type`,
        action: `Add node.type; allowed types: ${ALLOWED_NODE_TYPES}.`,
      });
    } else if (!(WORKFLOW_NODE_TYPES as readonly string[]).includes(value.type)) {
      addIssue(issues, {
        path: [...nodePath, 'type'],
        code: 'schema_invalid',
        message: `node ${typeof value.id === 'string' ? `"${value.id}"` : `at index ${index}`} has unknown type ${JSON.stringify(value.type)}; allowed types: ${ALLOWED_NODE_TYPES}`,
        ...(typeof value.id === 'string' ? { nodeId: value.id } : {}),
        action: `Change node.type to one of: ${ALLOWED_NODE_TYPES}. Use "end" for a terminal node, "agent" for LLM work, "branch" for conditional routing, and "loop"/"foreach" for repetition.`,
      });
    }
    const type = value.type;
    if (type === 'start') {
      startCount += 1;
    }
    if (type === 'end') {
      endCount += 1;
    }
    if (typeof value.id !== 'string' || value.id.trim().length === 0) {
      addIssue(issues, {
        path: [...nodePath, 'id'],
        code: 'schema_invalid',
        message: `node at index ${index} is missing string id`,
        action: 'Add a unique non-empty string id (e.g. "start", "done", "verify").',
      });
      continue;
    }
    const duplicateOf = byId.get(value.id);
    if (duplicateOf !== undefined) {
      addIssue(issues, {
        path: [...nodePath, 'id'],
        code: 'duplicate_node_id',
        message: `duplicate node id "${value.id}" (first at nodes[${duplicateOf.index}])`,
        nodeId: value.id,
      });
      continue;
    }
    byId.set(value.id, { node: value, index });
    if (value.type === 'branch') {
      checkRawBranchCases(value, value.id, nodePath, issues);
    }
    if (value.type === 'parallel') {
      checkRawParallelBranches(value, value.id, nodePath, issues);
      continue;
    }
    if ((value.type === 'foreach' || value.type === 'loop') && isRecord(value.body)) {
      validateRawGraph(value.body, [...nodePath, 'body'], issues);
    }
  }
  if (startCount !== 1) {
    addIssue(issues, {
      path: [...basePath, 'nodes'],
      code: 'start_count',
      message: `graph needs exactly one start node, found ${startCount}`,
    });
  }
  if (endCount < 1) {
    addIssue(issues, {
      path: [...basePath, 'nodes'],
      code: 'end_count',
      message: 'graph needs at least one end node',
    });
  }
  const edges = graph.edges;
  if (!Array.isArray(edges)) {
    return;
  }
  const edgeIds = new Set<string>();
  for (const [index, edge] of edges.entries()) {
    if (!isRecord(edge)) {
      continue;
    }
    const edgePath: IssuePath = [...basePath, 'edges', index];
    if (typeof edge.id === 'string') {
      if (edgeIds.has(edge.id)) {
        addIssue(issues, {
          path: [...edgePath, 'id'],
          code: 'duplicate_edge_id',
          message: `duplicate edge id "${edge.id}"`,
        });
      }
      edgeIds.add(edge.id);
    }
    const from = typeof edge.from === 'string' ? byId.get(edge.from) : undefined;
    const to = typeof edge.to === 'string' ? byId.get(edge.to) : undefined;
    if (typeof edge.from === 'string' && from === undefined) {
      addIssue(issues, {
        path: [...edgePath, 'from'],
        code: 'edge_endpoint_missing',
        message: `edge "${String(edge.id)}" references missing source node "${edge.from}"`,
      });
    }
    if (typeof edge.to === 'string' && to === undefined) {
      addIssue(issues, {
        path: [...edgePath, 'to'],
        code: 'edge_endpoint_missing',
        message: `edge "${String(edge.id)}" references missing target node "${edge.to}"`,
      });
    }
    if (from !== undefined && typeof edge.fromHandle === 'string') {
      const handles = handlesOfRawNode(from.node);
      if (handles !== null && !handles.has(edge.fromHandle)) {
        addIssue(issues, {
          path: [...edgePath, 'fromHandle'],
          code: 'edge_handle_invalid',
          message: `edge "${String(edge.id)}" uses handle "${edge.fromHandle}" not exposed by ${String(from.node.type)} node "${String(edge.from)}"`,
          nodeId: typeof edge.from === 'string' ? edge.from : undefined,
        });
      }
    }
  }
}

export function collectRawStructureIssues(input: unknown): WorkflowValidationIssue[] {
  const issues: WorkflowValidationIssue[] = [];
  if (!isRecord(input) || !isRecord(input.graph)) {
    return issues;
  }
  validateRawGraph(input.graph, ['graph'], issues);
  return issues;
}

function resolveNodeIdAtPath(root: unknown, path: IssuePath): string | undefined {
  let current: unknown = root;
  let lastNodeId: string | undefined;
  for (let index = 0; index < path.length; index += 1) {
    const segment = path[index];
    if (current === null || current === undefined || typeof current !== 'object') {
      break;
    }
    if (typeof segment === 'number') {
      if (Array.isArray(current)) {
        current = current[segment];
      } else {
        break;
      }
      continue;
    }
    if (typeof segment !== 'string') {
      break;
    }
    if (Array.isArray(current)) {
      break;
    }
    const record = current as Record<string, unknown>;
    if (segment === 'nodes' && typeof path[index + 1] === 'number') {
      const nodes = record[segment];
      if (Array.isArray(nodes)) {
        const nodeIndex = path[index + 1] as number;
        const node = nodes[nodeIndex];
        if (isRecord(node) && typeof node.id === 'string') {
          lastNodeId = node.id;
        }
      }
    }
    current = record[segment];
  }
  return lastNodeId;
}

export function mapZodPathToNodeId(input: unknown, path: IssuePath): string | undefined {
  return resolveNodeIdAtPath(input, path);
}
