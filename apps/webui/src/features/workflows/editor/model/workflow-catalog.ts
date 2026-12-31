import {
  WORKFLOW_FANOUT_MAX_ITEMS,
  type WorkflowGraph,
  type WorkflowNode,
  type WorkflowNodeType,
  type WorkflowSpec,
} from '@harnesys/contracts';

export type WorkflowNodeCatalogGroup = 'flow' | 'steps' | 'control' | 'output';

export interface WorkflowNodeTypeInfo {
  type: WorkflowNodeType;
  group: WorkflowNodeCatalogGroup;
  description: string;
}

export const WORKFLOW_NODE_GROUP_LABELS: Record<WorkflowNodeCatalogGroup, string> = {
  flow: 'Flow',
  steps: 'Steps',
  control: 'Control',
  output: 'Output',
};

export const WORKFLOW_NODE_GROUP_ORDER: readonly WorkflowNodeCatalogGroup[] = [
  'flow',
  'steps',
  'control',
  'output',
];

export const WORKFLOW_NODE_CATALOG: readonly WorkflowNodeTypeInfo[] = [
  { type: 'start', group: 'flow', description: 'Entry point of the graph.' },
  { type: 'end', group: 'flow', description: 'Finish the workflow or subgraph.' },
  { type: 'agent', group: 'steps', description: 'Run an agent in a hidden thread.' },
  {
    type: 'llm',
    group: 'steps',
    description: 'Call a chat model directly with optional tools and structured output.',
  },
  {
    type: 'decision',
    group: 'steps',
    description: 'Ask a decision model to classify, score or locate in the input.',
  },
  { type: 'script', group: 'steps', description: 'Run a shell command in the workspace.' },
  { type: 'transform', group: 'steps', description: 'Pure sandboxed JS transformation.' },
  {
    type: 'http',
    group: 'steps',
    description: 'Call a REST endpoint or webhook with Vault-backed auth.',
  },
  { type: 'tool', group: 'steps', description: 'Call an MCP or pack tool directly.' },
  { type: 'human', group: 'steps', description: 'Wait for a person: approval, form or question.' },
  { type: 'wait', group: 'steps', description: 'Wait for a timer or platform event.' },
  {
    type: 'branch',
    group: 'control',
    description: 'Route execution by case expressions with a default edge.',
  },
  { type: 'parallel', group: 'control', description: 'Run named branch graphs concurrently.' },
  { type: 'foreach', group: 'control', description: 'Fan out over an array with a body graph.' },
  { type: 'loop', group: 'control', description: 'Repeat a body graph until/while bounded.' },
  { type: 'subflow', group: 'control', description: 'Call another published workflow.' },
  { type: 'issueOp', group: 'output', description: 'Create or update issue cards.' },
  { type: 'notify', group: 'output', description: 'Send a notification to actors/roles.' },
  { type: 'note', group: 'output', description: 'Write a progress note.' },
  { type: 'fail', group: 'output', description: 'Fail deliberately with a typed error.' },
];

export function isWorkflowNodeType(value: string): value is WorkflowNodeType {
  return WORKFLOW_NODE_CATALOG.some((entry) => entry.type === value);
}

export function workflowNodeCatalogInfo(type: WorkflowNodeType): WorkflowNodeTypeInfo {
  const info = WORKFLOW_NODE_CATALOG.find((entry) => entry.type === type);
  if (info !== undefined) {
    return info;
  }
  return { type, group: 'steps', description: type };
}

export function emptyWorkflowSubgraph(): WorkflowGraph {
  return {
    nodes: [
      { id: 'start', type: 'start' },
      { id: 'end', type: 'end' },
    ],
    edges: [{ id: 'edge-start-end', from: 'start', fromHandle: 'out', to: 'end' }],
  };
}

export function workflowNodeSlug(type: WorkflowNodeType): string {
  if (type === 'issueOp') {
    return 'issue-op';
  }
  return type;
}

export function nextWorkflowNodeId(type: WorkflowNodeType, existingIds: readonly string[]): string {
  const base = workflowNodeSlug(type);
  const taken = new Set(existingIds);
  if (!taken.has(base)) {
    return base;
  }
  let suffix = 2;
  while (taken.has(`${base}-${suffix}`)) {
    suffix += 1;
  }
  return `${base}-${suffix}`;
}

const PLACEHOLDER_UUID = '00000000-0000-4000-8000-000000000000';

export function workflowNodeAddBlockedReason(
  type: WorkflowNodeType,
  graph: WorkflowGraph,
  options: { hasWorkflowTarget?: boolean } = {},
): string | null {
  if (type === 'start' && graph.nodes.some((node) => node.type === 'start')) {
    return 'Each graph needs exactly one start node.';
  }
  if (type === 'subflow' && options.hasWorkflowTarget === false) {
    return 'No other workflow is available to call as a subflow.';
  }
  return null;
}

export type WorkflowNodeAddResult = { ok: true; node: WorkflowNode } | { ok: false; error: string };

export function createWorkflowNodeForAdd(
  type: WorkflowNodeType,
  graph: WorkflowGraph,
  options: {
    agents?: readonly { id: string }[];
    workflowOptions?: readonly { id: string }[];
  } = {},
): WorkflowNodeAddResult {
  const blocked = workflowNodeAddBlockedReason(type, graph, {
    hasWorkflowTarget: (options.workflowOptions?.length ?? 0) > 0,
  });
  if (blocked !== null) {
    return { ok: false, error: blocked };
  }
  const id = nextWorkflowNodeId(
    type,
    graph.nodes.map((node) => node.id),
  );
  const agentId = options.agents?.[0]?.id;
  const workflowId = options.workflowOptions?.[0]?.id;
  return {
    ok: true,
    node: defaultWorkflowNode(type, id, {
      ...(agentId === undefined ? {} : { agentId }),
      ...(workflowId === undefined ? {} : { workflowId }),
    }),
  };
}

export function defaultWorkflowNode(
  type: WorkflowNodeType,
  id: string,
  options: { agentId?: string; workflowId?: string } = {},
): WorkflowNode {
  switch (type) {
    case 'start':
      return { id, type: 'start' };
    case 'end':
      return { id, type: 'end' };
    case 'agent':
      return {
        id,
        type: 'agent',
        prompt: 'Do the task.',
        agentId: options.agentId ?? PLACEHOLDER_UUID,
      };
    case 'llm':
      return { id, type: 'llm', prompt: 'Do the task.' };
    case 'decision':
      return {
        id,
        type: 'decision',
        state: { text: '{{ inputs }}' },
        questions: {
          classification: {
            type: 'choice',
            instructions: 'Classify the input',
            criteria: { a: 'Option A', b: 'Option B' },
          },
        },
      };
    case 'script':
      return {
        id,
        type: 'script',
        command: 'echo ok',
        shell: 'bash',
        timeoutS: 60,
      };
    case 'transform':
      return { id, type: 'transform', code: 'return input;' };
    case 'http':
      return { id, type: 'http', method: 'GET', url: 'https://example.com' };
    case 'tool':
      return { id, type: 'tool', name: 'tool_name', input: {} };
    case 'branch':
      return {
        id,
        type: 'branch',
        cases: [{ id: 'case-1', when: 'true' }],
      };
    case 'parallel':
      return {
        id,
        type: 'parallel',
        errorMode: 'fail-fast',
        branches: [{ id: 'branch-1', graph: emptyWorkflowSubgraph() }],
      };
    case 'foreach':
      return {
        id,
        type: 'foreach',
        items: 'inputs.items',
        body: emptyWorkflowSubgraph(),
        maxItems: WORKFLOW_FANOUT_MAX_ITEMS,
        errorMode: 'fail-fast',
        streaming: false,
      };
    case 'loop':
      return {
        id,
        type: 'loop',
        body: emptyWorkflowSubgraph(),
        until: 'state.done',
        maxIterations: 10,
        errorMode: 'fail-fast',
      };
    case 'subflow':
      return {
        id,
        type: 'subflow',
        workflowId: options.workflowId ?? PLACEHOLDER_UUID,
        inputs: {},
      };
    case 'human':
      return {
        id,
        type: 'human',
        kind: 'approval',
        title: 'Approval',
        allowAttachments: false,
        onTimeout: 'fail',
      };
    case 'wait':
      return {
        id,
        type: 'wait',
        waitFor: { kind: 'timer', durationMs: 60_000 },
      };
    case 'issueOp':
      return { id, type: 'issueOp', operation: 'create', input: {} };
    case 'notify':
      return {
        id,
        type: 'notify',
        title: 'Notification',
        text: 'Workflow event',
        targets: [{ kind: 'initiator' }],
      };
    case 'note':
      return { id, type: 'note', text: 'Note', level: 'info' };
    case 'fail':
      return { id, type: 'fail', code: 'internal_error', message: 'Workflow failed' };
  }
}

export function defaultWorkflowSpec(name = 'Untitled workflow'): WorkflowSpec {
  return {
    schemaVersion: 1,
    meta: { name, description: '', tags: [] },
    inputs: { type: 'object', properties: {} },
    outputs: { type: 'object', properties: {} },
    phases: [],
    graph: emptyWorkflowSubgraph(),
  };
}
