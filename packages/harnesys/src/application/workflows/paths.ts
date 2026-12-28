import type { WorkflowPathKey } from '@harnesys/contracts';
import { WORKFLOW_ROOT_PATH_KEY } from './types.ts';

export interface WorkflowNodePathIdentity {
  id: string;
  type: string;
}

export function workflowNodeSegment(node: WorkflowNodePathIdentity): string {
  return `${node.type}:${node.id}`;
}

export function nodePathKey(
  basePathKey: WorkflowPathKey,
  node: WorkflowNodePathIdentity,
): WorkflowPathKey {
  return `${basePathKey}/${workflowNodeSegment(node)}`;
}

export function foreachItemPathKey(
  basePathKey: WorkflowPathKey,
  node: WorkflowNodePathIdentity,
  index: number,
): WorkflowPathKey {
  assertIndex(index);
  return `${basePathKey}/${workflowNodeSegment(node)}[${index}]`;
}

export function loopIterationPathKey(
  basePathKey: WorkflowPathKey,
  node: WorkflowNodePathIdentity,
  iteration: number,
): WorkflowPathKey {
  assertIndex(iteration);
  return `${basePathKey}/${workflowNodeSegment(node)}[${iteration}]`;
}

export function parallelBranchPathKey(
  basePathKey: WorkflowPathKey,
  node: WorkflowNodePathIdentity,
  branchId: string,
): WorkflowPathKey {
  return `${basePathKey}/${workflowNodeSegment(node)}/branch:${branchId}`;
}

export function childNodePathKey(
  containerPathKey: WorkflowPathKey,
  node: WorkflowNodePathIdentity,
): WorkflowPathKey {
  return `${containerPathKey}/${workflowNodeSegment(node)}`;
}

/** True for both the path key itself and any nested/container item path below it. */
export function isPathKeyWithin(ancestor: WorkflowPathKey, candidate: WorkflowPathKey): boolean {
  if (ancestor === candidate) {
    return true;
  }
  if (ancestor === WORKFLOW_ROOT_PATH_KEY) {
    return candidate.startsWith(`${WORKFLOW_ROOT_PATH_KEY}/`);
  }
  return candidate.startsWith(`${ancestor}/`) || candidate.startsWith(`${ancestor}[`);
}

export function isDescendantPathKey(
  ancestor: WorkflowPathKey,
  candidate: WorkflowPathKey,
): boolean {
  return candidate !== ancestor && isPathKeyWithin(ancestor, candidate);
}

export function pathKeyDepth(pathKey: WorkflowPathKey): number {
  if (pathKey === WORKFLOW_ROOT_PATH_KEY) {
    return 0;
  }
  return pathKey.split('/').length;
}

/** Composes the accumulated parentStepPath for a nested subflow child run. */
export function composeSubflowStepPath(
  parentStepPath: WorkflowPathKey | null | undefined,
  stepPathKey: WorkflowPathKey,
): WorkflowPathKey {
  if (parentStepPath === null || parentStepPath === undefined || parentStepPath.trim() === '') {
    return stepPathKey;
  }
  if (stepPathKey === WORKFLOW_ROOT_PATH_KEY) {
    return parentStepPath;
  }
  const suffix = stepPathKey.startsWith(`${WORKFLOW_ROOT_PATH_KEY}/`)
    ? stepPathKey.slice(WORKFLOW_ROOT_PATH_KEY.length + 1)
    : stepPathKey.replace(/^\/+/, '');
  return suffix.length === 0 ? parentStepPath : `${parentStepPath}/${suffix}`;
}

/** Derives nested subflow call depth from the parent step path stored on a child run. */
export function subflowDepthFromPathKey(
  parentStepPath: WorkflowPathKey | null | undefined,
): number {
  if (parentStepPath === null || parentStepPath === undefined) {
    return 0;
  }
  return parentStepPath.split('/').filter((segment) => segment.startsWith('subflow:')).length;
}

function assertIndex(index: number): void {
  if (!Number.isInteger(index) || index < 0) {
    throw new RangeError(`workflow path index must be a non-negative integer, got ${index}`);
  }
}
