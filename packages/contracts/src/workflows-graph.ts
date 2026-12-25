import { z } from 'zod';
import {
  WORKFLOW_AGENT_CONCURRENCY_MAX,
  WORKFLOW_FANOUT_MAX_ITEMS,
  WORKFLOW_MAX_BRANCH_CASES,
  WORKFLOW_MAX_LOOP_ITERATIONS,
  WORKFLOW_MAX_NODES_PER_GRAPH,
  WORKFLOW_MAX_PARALLEL_BRANCHES,
  WorkflowErrorModeSchema,
  type WorkflowHandle,
  WorkflowHandleSchema,
  type WorkflowNodeId,
  WorkflowNodeIdSchema,
  type WorkflowOnError,
  type WorkflowPhaseId,
  WorkflowPhaseIdSchema,
  WorkflowRetrySchema,
  type WorkflowWorkspaceRef,
  WorkflowWorkspaceRefSchema,
  type WorkflowWorktreePolicy,
  WorkflowWorktreePolicySchema,
} from './workflows-common.ts';
import {
  AgentNodeSchema,
  BranchNodeSchema,
  DecisionNodeSchema,
  EndNodeSchema,
  FailNodeSchema,
  HttpNodeSchema,
  HumanNodeSchema,
  IssueOpNodeSchema,
  LlmNodeSchema,
  NoteNodeSchema,
  NotifyNodeSchema,
  ScriptNodeSchema,
  StartNodeSchema,
  SubflowNodeSchema,
  ToolNodeSchema,
  TransformNodeSchema,
  WaitNodeSchema,
} from './workflows-steps.ts';

export interface WorkflowEdge {
  id: string;
  from: WorkflowNodeId;
  fromHandle: WorkflowHandle;
  to: WorkflowNodeId;
  label?: string;
}

export interface WorkflowGraphLayoutNode {
  x: number;
  y: number;
}

export interface WorkflowGraphLayout {
  nodes: Record<string, WorkflowGraphLayoutNode>;
}

export interface WorkflowGraph {
  nodes: WorkflowNode[];
  edges: WorkflowEdge[];
  layout?: WorkflowGraphLayout;
}

export interface WorkflowParallelBranch {
  id: WorkflowNodeId;
  label?: string;
  graph: WorkflowGraph;
}

interface WorkflowNodeBaseFields {
  id: WorkflowNodeId;
  phase?: WorkflowPhaseId;
  label?: string;
  retry?: z.infer<typeof WorkflowRetrySchema>;
  timeoutMs?: number;
  onError?: WorkflowOnError;
  worktreePolicy?: WorkflowWorktreePolicy;
}

export interface WorkflowParallelNode extends WorkflowNodeBaseFields {
  type: 'parallel';
  branches: WorkflowParallelBranch[];
  errorMode: z.infer<typeof WorkflowErrorModeSchema>;
}

export interface WorkflowForeachNode extends WorkflowNodeBaseFields {
  type: 'foreach';
  items: string;
  itemKey?: string;
  concurrency?: number | string;
  body: WorkflowGraph;
  maxItems: number;
  errorMode: z.infer<typeof WorkflowErrorModeSchema>;
  streaming: boolean;
  workspace?: WorkflowWorkspaceRef;
}

export interface WorkflowLoopNode extends WorkflowNodeBaseFields {
  type: 'loop';
  body: WorkflowGraph;
  until?: string;
  while?: string;
  maxIterations: number;
  errorMode: z.infer<typeof WorkflowErrorModeSchema>;
}

export const WorkflowEdgeSchema: z.ZodType<WorkflowEdge> = z
  .object({
    id: z.string().min(1).max(128),
    from: WorkflowNodeIdSchema,
    fromHandle: WorkflowHandleSchema,
    to: WorkflowNodeIdSchema,
    label: z.string().trim().min(1).max(160).optional(),
  })
  .strict();

export const WorkflowParallelBranchSchema: z.ZodType<WorkflowParallelBranch> = z
  .object({
    id: WorkflowNodeIdSchema,
    label: z.string().trim().min(1).max(160).optional(),
    graph: z.lazy(() => WorkflowGraphSchema),
  })
  .strict();

export const WorkflowParallelNodeSchema: z.ZodType<WorkflowParallelNode> = z
  .object({
    id: WorkflowNodeIdSchema,
    phase: WorkflowPhaseIdSchema.optional(),
    label: z.string().trim().min(1).max(160).optional(),
    retry: WorkflowRetrySchema.optional(),
    timeoutMs: z.number().int().min(1).optional(),
    onError: z.enum(['fail', 'error-edge']).optional(),
    worktreePolicy: WorkflowWorktreePolicySchema.optional(),
    type: z.literal('parallel'),
    branches: z.array(WorkflowParallelBranchSchema).min(1).max(WORKFLOW_MAX_PARALLEL_BRANCHES),
    errorMode: WorkflowErrorModeSchema.default('fail-fast'),
  })
  .strict();

export const WorkflowForeachNodeSchema: z.ZodType<WorkflowForeachNode> = z
  .object({
    id: WorkflowNodeIdSchema,
    phase: WorkflowPhaseIdSchema.optional(),
    label: z.string().trim().min(1).max(160).optional(),
    retry: WorkflowRetrySchema.optional(),
    timeoutMs: z.number().int().min(1).optional(),
    onError: z.enum(['fail', 'error-edge']).optional(),
    worktreePolicy: WorkflowWorktreePolicySchema.optional(),
    type: z.literal('foreach'),
    items: z.string().trim().min(1).max(4000),
    itemKey: z.string().trim().min(1).max(4000).optional(),
    concurrency: z
      .union([
        z.number().int().min(1).max(WORKFLOW_AGENT_CONCURRENCY_MAX),
        z.string().trim().min(1).max(4000),
      ])
      .optional(),
    body: z.lazy(() => WorkflowGraphSchema),
    maxItems: z
      .number()
      .int()
      .min(1)
      .max(WORKFLOW_FANOUT_MAX_ITEMS)
      .default(WORKFLOW_FANOUT_MAX_ITEMS),
    errorMode: WorkflowErrorModeSchema.default('fail-fast'),
    streaming: z.boolean().default(false),
    workspace: WorkflowWorkspaceRefSchema.optional(),
  })
  .strict();

export const WorkflowLoopNodeSchema: z.ZodType<WorkflowLoopNode> = z
  .object({
    id: WorkflowNodeIdSchema,
    phase: WorkflowPhaseIdSchema.optional(),
    label: z.string().trim().min(1).max(160).optional(),
    retry: WorkflowRetrySchema.optional(),
    timeoutMs: z.number().int().min(1).optional(),
    onError: z.enum(['fail', 'error-edge']).optional(),
    worktreePolicy: WorkflowWorktreePolicySchema.optional(),
    type: z.literal('loop'),
    body: z.lazy(() => WorkflowGraphSchema),
    until: z.string().trim().min(1).max(4000).optional(),
    while: z.string().trim().min(1).max(4000).optional(),
    maxIterations: z.number().int().min(1).max(WORKFLOW_MAX_LOOP_ITERATIONS),
    errorMode: WorkflowErrorModeSchema.default('fail-fast'),
  })
  .strict()
  .superRefine((node, ctx) => {
    if (node.until === undefined && node.while === undefined) {
      ctx.addIssue({
        code: 'custom',
        path: ['until'],
        message: 'loop needs at least one of until or while to bound iterations',
      });
    }
  });

export const WorkflowNodeSchema = z.union([
  StartNodeSchema,
  EndNodeSchema,
  AgentNodeSchema,
  LlmNodeSchema,
  DecisionNodeSchema,
  ScriptNodeSchema,
  TransformNodeSchema,
  HttpNodeSchema,
  ToolNodeSchema,
  BranchNodeSchema,
  WorkflowParallelNodeSchema,
  WorkflowForeachNodeSchema,
  WorkflowLoopNodeSchema,
  SubflowNodeSchema,
  HumanNodeSchema,
  WaitNodeSchema,
  IssueOpNodeSchema,
  NotifyNodeSchema,
  NoteNodeSchema,
  FailNodeSchema,
]);
export type WorkflowNode = z.infer<typeof WorkflowNodeSchema>;

function handlesForNode(node: WorkflowNode): Set<string> {
  switch (node.type) {
    case 'start':
      return new Set(['out']);
    case 'end':
      return new Set();
    case 'branch':
      return new Set(['default', ...node.cases.map((entry) => `case:${entry.id}`)]);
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

function checkGraphNodes(graph: WorkflowGraph, ctx: z.RefinementCtx): void {
  if (graph.nodes.length > WORKFLOW_MAX_NODES_PER_GRAPH) {
    ctx.addIssue({
      code: 'custom',
      path: ['nodes'],
      message: `graph has more than ${WORKFLOW_MAX_NODES_PER_GRAPH} nodes`,
    });
  }
  const seen = new Set<string>();
  const byId = new Map<string, WorkflowNode>();
  for (const node of graph.nodes) {
    if (seen.has(node.id)) {
      ctx.addIssue({ code: 'custom', path: ['nodes'], message: `duplicate node id "${node.id}"` });
    }
    seen.add(node.id);
    byId.set(node.id, node);
    if (node.type === 'branch' && node.cases.length > WORKFLOW_MAX_BRANCH_CASES) {
      ctx.addIssue({
        code: 'custom',
        path: ['nodes'],
        message: `branch "${node.id}" has too many cases`,
      });
    }
    if (node.type === 'parallel') {
      const branchIds = node.branches.map((branch) => branch.id);
      if (new Set(branchIds).size !== branchIds.length) {
        ctx.addIssue({
          code: 'custom',
          path: ['nodes'],
          message: `parallel "${node.id}" branch ids must be unique`,
        });
      }
    }
  }
  const starts = graph.nodes.filter((node) => node.type === 'start');
  if (starts.length !== 1) {
    ctx.addIssue({
      code: 'custom',
      path: ['nodes'],
      message: 'graph needs exactly one start node',
    });
  }
  if (!graph.nodes.some((node) => node.type === 'end')) {
    ctx.addIssue({ code: 'custom', path: ['nodes'], message: 'graph needs at least one end node' });
  }
  checkGraphEdges(graph, byId, ctx);
}

function checkGraphEdges(
  graph: WorkflowGraph,
  byId: Map<string, WorkflowNode>,
  ctx: z.RefinementCtx,
): void {
  const edgeIds = new Set<string>();
  for (const edge of graph.edges) {
    if (edgeIds.has(edge.id)) {
      ctx.addIssue({ code: 'custom', path: ['edges'], message: `duplicate edge id "${edge.id}"` });
    }
    edgeIds.add(edge.id);
    const from = byId.get(edge.from);
    const to = byId.get(edge.to);
    if (from === undefined) {
      ctx.addIssue({
        code: 'custom',
        path: ['edges'],
        message: `edge "${edge.id}" references missing source node "${edge.from}"`,
      });
      continue;
    }
    if (to === undefined) {
      ctx.addIssue({
        code: 'custom',
        path: ['edges'],
        message: `edge "${edge.id}" references missing target node "${edge.to}"`,
      });
      continue;
    }
    if (!handlesForNode(from).has(edge.fromHandle)) {
      ctx.addIssue({
        code: 'custom',
        path: ['edges'],
        message: `edge "${edge.id}" uses handle "${edge.fromHandle}" not exposed by ${from.type} node "${from.id}"`,
      });
    }
  }
}

export const WorkflowGraphSchema: z.ZodType<WorkflowGraph> = z
  .lazy(() =>
    z
      .object({
        nodes: z.array(WorkflowNodeSchema).min(2),
        edges: z.array(WorkflowEdgeSchema),
        layout: z
          .object({
            nodes: z.record(
              z.string(),
              z.object({ x: z.number().finite(), y: z.number().finite() }).strict(),
            ),
          })
          .strict()
          .optional(),
      })
      .strict(),
  )
  .superRefine((graph, ctx) => checkGraphNodes(graph, ctx));
