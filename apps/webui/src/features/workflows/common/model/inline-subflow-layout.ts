// biome-ignore-all lint/style/noExcessiveLinesPerFile: inline planning keeps subflow and container frame layout together
import type { SubflowNode, WorkflowGraph, WorkflowNode } from '@harnesys/contracts';
import { isWorkflowBodyContainer, type WorkflowBodyContainerNode } from './graph-drill';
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
  type WorkflowInlineContainerInfo,
  type WorkflowInlineFrame,
  type WorkflowInlineInput,
  type WorkflowInlineSubflowAvailability,
  type WorkflowInlineSubflowInfo,
  type WorkflowInlineSubflowState,
  type WorkflowSubflowCatalog,
  type WorkflowSubflowSource,
} from './inline-subflow-types';

const INLINE_BRANCH_GAP = 28;

export interface WorkflowInlinePlanChild {
  plan: WorkflowInlineGraphPlan;
  offset: WorkflowPoint;
  branchId?: string;
}

export interface WorkflowInlinePlanNode {
  node: WorkflowNode;
  size: WorkflowNodeSize;
  subflow?: WorkflowInlineSubflowInfo;
  container?: WorkflowInlineContainerInfo;
  frame?: WorkflowInlineFrame;
  childPlans?: WorkflowInlinePlanChild[];
}

export interface WorkflowInlineGraphPlan {
  graph: WorkflowGraph;
  path: readonly string[];
  depth: number;
  containingGroupId: string | null;
  ancestorGroupIds: readonly string[];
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

interface FrameLayout {
  frame: WorkflowInlineFrame;
  offsets: WorkflowPoint[];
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

function layoutChildPlans(plans: readonly WorkflowInlineGraphPlan[]): FrameLayout {
  const measured = plans.map((plan) => {
    const bounds = directNodeBounds(plan);
    return {
      bounds,
      spanX: bounds.maxX - bounds.minX,
      spanY: bounds.maxY - bounds.minY,
    };
  });
  const maxSpanX = measured.reduce((value, entry) => Math.max(value, entry.spanX), 0);
  const totalSpanY = measured.reduce(
    (value, entry, index) => value + entry.spanY + (index === 0 ? 0 : INLINE_BRANCH_GAP),
    0,
  );
  const width = Math.max(
    WORKFLOW_INLINE_MIN_FRAME_WIDTH,
    maxSpanX + WORKFLOW_INLINE_FRAME_PADDING * 2,
  );
  const height = Math.max(
    WORKFLOW_INLINE_MIN_FRAME_HEIGHT,
    WORKFLOW_INLINE_HEADER_HEIGHT + totalSpanY + WORKFLOW_INLINE_FRAME_PADDING * 2,
  );
  let cursorY = WORKFLOW_INLINE_HEADER_HEIGHT + WORKFLOW_INLINE_FRAME_PADDING;
  const offsets = measured.map((entry) => {
    const offset: WorkflowPoint = {
      x: WORKFLOW_INLINE_FRAME_PADDING + (maxSpanX - entry.spanX) / 2 - entry.bounds.minX,
      y: cursorY - entry.bounds.minY,
    };
    cursorY += entry.spanY + INLINE_BRANCH_GAP;
    return offset;
  });
  return {
    frame: { width, height, headerHeight: WORKFLOW_INLINE_HEADER_HEIGHT },
    offsets,
  };
}

interface SubflowResolution {
  info: WorkflowInlineSubflowInfo;
  frame?: WorkflowInlineFrame;
  childPlans?: WorkflowInlinePlanChild[];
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
  ancestors: readonly string[],
  inlineId: string,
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
    [...ancestors, inlineId],
    inlineId,
  );
  const layout = layoutChildPlans([childPlan]);
  const offset = layout.offsets[0] ?? { x: 0, y: 0 };
  return {
    info: {
      workflowId: node.workflowId,
      ...(versionId === undefined ? {} : { versionId }),
      ...(source.name === undefined ? {} : { workflowName: source.name }),
      availability: 'available',
      state: 'expanded',
      childNodeCount: countWorkflowGraphNodes(spec.graph),
    },
    frame: layout.frame,
    childPlans: [{ plan: childPlan, offset }],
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
  ancestors: readonly string[],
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
  return expandedResolution(
    node,
    source,
    versionId,
    path,
    depth,
    ancestry,
    ancestors,
    inlineId,
    context,
  );
}

interface ContainerResolution {
  info: WorkflowInlineContainerInfo;
  frame?: WorkflowInlineFrame;
  childPlans?: WorkflowInlinePlanChild[];
}

function containerChildNodeCount(node: WorkflowBodyContainerNode): number {
  switch (node.type) {
    case 'parallel':
      return node.branches.reduce((total, branch) => total + branch.graph.nodes.length, 0);
    case 'foreach':
    case 'loop':
      return node.body.nodes.length;
  }
}

function resolveContainerNode(
  node: WorkflowBodyContainerNode,
  path: readonly string[],
  depth: number,
  ancestry: readonly string[],
  ancestors: readonly string[],
  context: PlanContext,
): ContainerResolution {
  const inlineId = workflowInlineNodeId(path, node.id);
  const base: WorkflowInlineContainerInfo = {
    state: 'collapsed',
    childNodeCount: containerChildNodeCount(node),
    ...(node.type === 'parallel' ? { branchCount: node.branches.length } : {}),
  };
  if (!isInlinePathExpanded(context, inlineId) || depth >= context.maxDepth) {
    return { info: base };
  }
  const childAncestors = [...ancestors, inlineId];
  const childPath = [...path, node.id];
  const plans =
    node.type === 'parallel'
      ? node.branches.map((branch) =>
          prepareGraph(
            branch.graph,
            [...childPath, branch.id],
            depth + 1,
            ancestry,
            false,
            context,
            childAncestors,
            inlineId,
          ),
        )
      : [
          prepareGraph(
            node.body,
            childPath,
            depth + 1,
            ancestry,
            false,
            context,
            childAncestors,
            inlineId,
          ),
        ];
  const layout = layoutChildPlans(plans);
  const childPlans: WorkflowInlinePlanChild[] = plans.map((plan, index) => ({
    plan,
    offset: layout.offsets[index] ?? { x: 0, y: 0 },
    ...(node.type === 'parallel' && node.branches[index] !== undefined
      ? { branchId: node.branches[index].id }
      : {}),
  }));
  return {
    info: { ...base, state: 'expanded' },
    frame: layout.frame,
    childPlans,
  };
}

function prepareNode(
  node: WorkflowNode,
  path: readonly string[],
  depth: number,
  ancestry: readonly string[],
  ancestors: readonly string[],
  context: PlanContext,
): WorkflowInlinePlanNode {
  if (node.type === 'subflow') {
    const resolved = resolveSubflowNode(node, path, depth, ancestry, ancestors, context);
    const size = resolved.frame
      ? { width: resolved.frame.width, height: resolved.frame.height }
      : estimateWorkflowNodeSize(node);
    return {
      node,
      size,
      subflow: resolved.info,
      ...(resolved.frame === undefined ? {} : { frame: resolved.frame }),
      ...(resolved.childPlans === undefined ? {} : { childPlans: resolved.childPlans }),
    };
  }
  if (isWorkflowBodyContainer(node)) {
    const resolved = resolveContainerNode(node, path, depth, ancestry, ancestors, context);
    const size = resolved.frame
      ? { width: resolved.frame.width, height: resolved.frame.height }
      : estimateWorkflowNodeSize(node);
    return {
      node,
      size,
      container: resolved.info,
      ...(resolved.frame === undefined ? {} : { frame: resolved.frame }),
      ...(resolved.childPlans === undefined ? {} : { childPlans: resolved.childPlans }),
    };
  }
  return { node, size: estimateWorkflowNodeSize(node) };
}

function prepareGraph(
  graph: WorkflowGraph,
  path: readonly string[],
  depth: number,
  ancestry: readonly string[],
  isRoot: boolean,
  context: PlanContext,
  ancestorGroupIds: readonly string[],
  containingGroupId: string | null,
): WorkflowInlineGraphPlan {
  const nodes = graph.nodes.map((node) =>
    prepareNode(node, path, depth, ancestry, ancestorGroupIds, context),
  );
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
    containingGroupId,
    ancestorGroupIds,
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
  return prepareGraph(input.graph, [], 0, ancestry, true, context, [], null);
}
