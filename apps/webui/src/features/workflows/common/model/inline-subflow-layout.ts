import type { SubflowNode, WorkflowGraph, WorkflowNode } from '@harnesys/contracts';
import {
  estimateWorkflowNodeSize,
  layoutWorkflowGraph,
  type WorkflowLayoutSpacing,
  type WorkflowNodeSize,
} from './graph-layout';
import type { WorkflowPoint, WorkflowRankdir } from './graph-types';
import {
  countWorkflowGraphNodes,
  resolveWorkflowSubflowSource,
  subflowUnavailableMessage,
  workflowInlineNodeId,
  workflowSubflowAvailabilityOf,
} from './inline-subflow-sources';
import {
  WORKFLOW_INLINE_FRAME_PADDING,
  WORKFLOW_INLINE_HEADER_HEIGHT,
  WORKFLOW_INLINE_MAX_DEPTH,
  WORKFLOW_INLINE_MIN_FRAME_HEIGHT,
  WORKFLOW_INLINE_MIN_FRAME_WIDTH,
  type WorkflowInlineFrame,
  type WorkflowInlineInput,
  type WorkflowInlineSubflowAvailability,
  type WorkflowInlineSubflowInfo,
  type WorkflowInlineSubflowState,
  type WorkflowSubflowCatalog,
  type WorkflowSubflowSource,
} from './inline-subflow-types';

export interface WorkflowInlinePlanNode {
  node: WorkflowNode;
  size: WorkflowNodeSize;
  subflow?: WorkflowInlineSubflowInfo;
  frame?: WorkflowInlineFrame;
  childPlan?: WorkflowInlineGraphPlan;
  /** Offset applied to the child plan origin relative to the frame top-left. */
  childOffset?: WorkflowPoint;
}

export interface WorkflowInlineGraphPlan {
  graph: WorkflowGraph;
  path: readonly string[];
  depth: number;
  containingGroupId: string | null;
  nodes: WorkflowInlinePlanNode[];
  positions: Record<string, WorkflowPoint>;
}

interface PlanContext {
  catalog: WorkflowSubflowCatalog | undefined;
  collapsed: ReadonlySet<string>;
  expanded: ReadonlySet<string>;
  expandByDefault: boolean;
  maxDepth: number;
  rankdir: WorkflowRankdir;
  spacing: WorkflowLayoutSpacing | undefined;
  useSavedPositions: boolean;
  positions: Readonly<Record<string, WorkflowPoint>> | undefined;
}

interface ContentBounds {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

function directNodeBounds(plan: WorkflowInlineGraphPlan): ContentBounds {
  if (plan.nodes.length === 0) {
    return { minX: 0, minY: 0, maxX: 0, maxY: 0 };
  }
  let minX = Number.POSITIVE_INFINITY;
  let minY = Number.POSITIVE_INFINITY;
  let maxX = Number.NEGATIVE_INFINITY;
  let maxY = Number.NEGATIVE_INFINITY;
  for (const entry of plan.nodes) {
    const position = plan.positions[entry.node.id] ?? { x: 0, y: 0 };
    minX = Math.min(minX, position.x);
    minY = Math.min(minY, position.y);
    maxX = Math.max(maxX, position.x + entry.size.width);
    maxY = Math.max(maxY, position.y + entry.size.height);
  }
  return { minX, minY, maxX, maxY };
}

interface SubflowResolution {
  info: WorkflowInlineSubflowInfo;
  frame?: WorkflowInlineFrame;
  childPlan?: WorkflowInlineGraphPlan;
  childOffset?: WorkflowPoint;
}

function unavailableResolution(
  workflowId: string,
  source: WorkflowSubflowSource | undefined,
  versionId: string | undefined,
  availability: WorkflowInlineSubflowAvailability,
  state: WorkflowInlineSubflowState,
  maxDepth: number,
): SubflowResolution {
  const name = source?.name;
  const message = source?.message ?? subflowUnavailableMessage(availability, name, maxDepth);
  return {
    info: {
      workflowId,
      ...(versionId === undefined ? {} : { versionId }),
      ...(name === undefined ? {} : { workflowName: name }),
      availability,
      state,
      ...(source?.spec ? { childNodeCount: countWorkflowGraphNodes(source.spec.graph) } : {}),
      message,
    },
  };
}

function expandedResolution(
  node: SubflowNode,
  source: WorkflowSubflowSource,
  versionId: string | undefined,
  path: readonly string[],
  depth: number,
  ancestry: readonly string[],
  context: PlanContext,
): SubflowResolution {
  const spec = source.spec;
  if (spec === null || spec === undefined) {
    return unavailableResolution(
      node.workflowId,
      source,
      versionId,
      'missing',
      'unavailable',
      context.maxDepth,
    );
  }
  const childPlan = prepareGraph(
    spec.graph,
    [...path, node.id],
    depth + 1,
    [...ancestry, node.workflowId],
    false,
    context,
  );
  const bounds = directNodeBounds(childPlan);
  const spanX = bounds.maxX - bounds.minX;
  const spanY = bounds.maxY - bounds.minY;
  const width = Math.max(
    WORKFLOW_INLINE_MIN_FRAME_WIDTH,
    spanX + WORKFLOW_INLINE_FRAME_PADDING * 2,
  );
  const height = Math.max(
    WORKFLOW_INLINE_MIN_FRAME_HEIGHT,
    WORKFLOW_INLINE_HEADER_HEIGHT + spanY + WORKFLOW_INLINE_FRAME_PADDING * 2,
  );
  const frame: WorkflowInlineFrame = {
    width,
    height,
    headerHeight: WORKFLOW_INLINE_HEADER_HEIGHT,
  };
  const childOffset: WorkflowPoint = {
    x: WORKFLOW_INLINE_FRAME_PADDING - bounds.minX,
    y: WORKFLOW_INLINE_HEADER_HEIGHT + WORKFLOW_INLINE_FRAME_PADDING - bounds.minY,
  };
  return {
    info: {
      workflowId: node.workflowId,
      ...(versionId === undefined ? {} : { versionId }),
      ...(source.name === undefined ? {} : { workflowName: source.name }),
      availability: 'available',
      state: 'expanded',
      childNodeCount: countWorkflowGraphNodes(spec.graph),
    },
    frame,
    childPlan,
    childOffset,
  };
}

function isInlinePathExpanded(context: PlanContext, inlineId: string): boolean {
  if (context.collapsed.has(inlineId)) {
    return false;
  }
  if (context.expanded.has(inlineId)) {
    return true;
  }
  return context.expandByDefault;
}

function resolveSubflowNode(
  node: SubflowNode,
  path: readonly string[],
  depth: number,
  ancestry: readonly string[],
  context: PlanContext,
): SubflowResolution {
  const source = resolveWorkflowSubflowSource(context.catalog, node.workflowId, node.versionId);
  const versionId = source?.versionId ?? node.versionId;
  if (ancestry.includes(node.workflowId)) {
    return unavailableResolution(
      node.workflowId,
      source,
      versionId,
      'cycle',
      'unavailable',
      context.maxDepth,
    );
  }
  const availability = workflowSubflowAvailabilityOf(source);
  if (
    source === undefined ||
    source.spec === null ||
    source.spec === undefined ||
    availability !== 'available'
  ) {
    const resolvedAvailability = availability === 'available' ? 'missing' : availability;
    return unavailableResolution(
      node.workflowId,
      source,
      versionId,
      resolvedAvailability,
      'unavailable',
      context.maxDepth,
    );
  }
  if (depth >= context.maxDepth) {
    return unavailableResolution(
      node.workflowId,
      source,
      versionId,
      'depth-limit',
      'unavailable',
      context.maxDepth,
    );
  }
  const inlineId = workflowInlineNodeId(path, node.id);
  if (!isInlinePathExpanded(context, inlineId)) {
    return {
      info: {
        workflowId: node.workflowId,
        ...(versionId === undefined ? {} : { versionId }),
        ...(source.name === undefined ? {} : { workflowName: source.name }),
        availability: 'available',
        state: 'collapsed',
        childNodeCount: countWorkflowGraphNodes(source.spec.graph),
      },
    };
  }
  return expandedResolution(node, source, versionId, path, depth, ancestry, context);
}

function prepareNode(
  node: WorkflowNode,
  path: readonly string[],
  depth: number,
  ancestry: readonly string[],
  context: PlanContext,
): WorkflowInlinePlanNode {
  if (node.type !== 'subflow') {
    return { node, size: estimateWorkflowNodeSize(node) };
  }
  const resolved = resolveSubflowNode(node, path, depth, ancestry, context);
  const size = resolved.frame
    ? { width: resolved.frame.width, height: resolved.frame.height }
    : estimateWorkflowNodeSize(node);
  return {
    node,
    size,
    subflow: resolved.info,
    ...(resolved.frame === undefined ? {} : { frame: resolved.frame }),
    ...(resolved.childPlan === undefined ? {} : { childPlan: resolved.childPlan }),
    ...(resolved.childOffset === undefined ? {} : { childOffset: resolved.childOffset }),
  };
}

function prepareGraph(
  graph: WorkflowGraph,
  path: readonly string[],
  depth: number,
  ancestry: readonly string[],
  isRoot: boolean,
  context: PlanContext,
): WorkflowInlineGraphPlan {
  const nodes = graph.nodes.map((node) => prepareNode(node, path, depth, ancestry, context));
  const sizes = new Map(nodes.map((entry) => [entry.node.id, entry.size] as const));
  const layout = layoutWorkflowGraph(graph, {
    rankdir: context.rankdir,
    ...(context.spacing === undefined ? {} : { spacing: context.spacing }),
    useSavedPositions: isRoot && context.useSavedPositions,
    nodeSize: (node) => sizes.get(node.id) ?? estimateWorkflowNodeSize(node),
  });
  const positions: Record<string, WorkflowPoint> = { ...layout.positions };
  if (isRoot && context.positions !== undefined) {
    for (const node of graph.nodes) {
      const override = context.positions[node.id];
      if (override !== undefined && Number.isFinite(override.x) && Number.isFinite(override.y)) {
        positions[node.id] = { x: override.x, y: override.y };
      }
    }
  }
  return {
    graph,
    path,
    depth,
    containingGroupId: path.length === 0 ? null : path.join('/'),
    nodes,
    positions,
  };
}

export function prepareWorkflowInlinePlan(input: WorkflowInlineInput): WorkflowInlineGraphPlan {
  const context: PlanContext = {
    catalog: input.catalog,
    collapsed: new Set(input.collapsed ?? []),
    expanded: new Set(input.expanded ?? []),
    expandByDefault: input.expandByDefault !== false,
    maxDepth: input.maxDepth ?? WORKFLOW_INLINE_MAX_DEPTH,
    rankdir: input.rankdir ?? 'LR',
    spacing: input.spacing,
    useSavedPositions: input.useSavedPositions !== false,
    positions: input.positions,
  };
  const ancestry = input.rootWorkflowId === undefined ? [] : [input.rootWorkflowId];
  return prepareGraph(input.graph, [], 0, ancestry, true, context);
}
