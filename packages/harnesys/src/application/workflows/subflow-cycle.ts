import { WORKFLOW_SUBFLOW_MAX_DEPTH, type WorkflowSpec } from '@harnesys/contracts';
import {
  collectWorkflowSubflowRefsWithPaths,
  type LocatedWorkflowSubflowRef,
} from './subflow-refs.ts';

export interface ResolvedSubflowTarget {
  workflowId: string;
  versionId: string;
  spec: WorkflowSpec;
}

export type SubflowTargetResolver = (
  workflowId: string,
  versionId: string | undefined,
) => Promise<ResolvedSubflowTarget | null>;

export interface SubflowCycleSearch {
  ref: LocatedWorkflowSubflowRef;
  resolve: SubflowTargetResolver;
  /** Workflow being updated/published; unpinned references back to it close a cycle. */
  currentWorkflowId?: string;
  maxDepth?: number;
}

export interface SubflowCycle {
  /** Workflow ids starting at the referenced target and ending at the repeated target. */
  chain: string[];
}

interface CycleWalkContext {
  resolve: SubflowTargetResolver;
  currentWorkflowId?: string;
  maxDepth: number;
}

async function walkSubflowTargets(
  target: ResolvedSubflowTarget,
  visited: ReadonlySet<string>,
  chain: readonly string[],
  depth: number,
  context: CycleWalkContext,
): Promise<SubflowCycle | null> {
  if (depth >= context.maxDepth) {
    return null;
  }
  for (const child of collectWorkflowSubflowRefsWithPaths(target.spec)) {
    if (
      context.currentWorkflowId !== undefined &&
      child.workflowId === context.currentWorkflowId &&
      child.versionId === undefined
    ) {
      return { chain: [...chain, child.workflowId] };
    }
    const resolved = await context.resolve(child.workflowId, child.versionId);
    if (resolved === null) {
      continue;
    }
    const key = `${resolved.workflowId}:${resolved.versionId}`;
    const nextChain = [...chain, resolved.workflowId];
    if (visited.has(key)) {
      return { chain: nextChain };
    }
    const nextVisited = new Set(visited);
    nextVisited.add(key);
    const cycle = await walkSubflowTargets(resolved, nextVisited, nextChain, depth + 1, context);
    if (cycle !== null) {
      return cycle;
    }
  }
  return null;
}

/**
 * Detects a subflow cycle reachable from one candidate subflow reference by
 * following resolved published versions (pinned `versionId` or active). Visited
 * identities are scoped to the current path so shared dependencies are not
 * mistaken for cycles. A direct self-reference of the candidate being
 * updated/published is allowed at the root edge, while returning to it through
 * another workflow is reported as a cycle.
 */
export async function findSubflowCycle(search: SubflowCycleSearch): Promise<SubflowCycle | null> {
  const { ref, resolve, currentWorkflowId } = search;
  if (currentWorkflowId !== undefined && ref.workflowId === currentWorkflowId) {
    return null;
  }
  const target = await resolve(ref.workflowId, ref.versionId);
  if (target === null) {
    return null;
  }
  const key = `${target.workflowId}:${target.versionId}`;
  return await walkSubflowTargets(target, new Set([key]), [target.workflowId], 1, {
    resolve,
    ...(currentWorkflowId === undefined ? {} : { currentWorkflowId }),
    maxDepth: search.maxDepth ?? WORKFLOW_SUBFLOW_MAX_DEPTH,
  });
}
