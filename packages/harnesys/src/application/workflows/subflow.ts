import {
  WORKFLOW_SUBFLOW_MAX_DEPTH,
  type SubflowNode,
  type WorkflowPathKey,
  type WorkflowRunError,
} from '@harnesys/contracts';
import { renderTemplatesDeep } from './context.ts';
import { type WorkflowExpressionContext, WorkflowSemanticError } from './types.ts';

export interface SubflowEntryInput {
  node: SubflowNode;
  parentDepth: number;
  maxDepth?: number;
  pathKey?: WorkflowPathKey;
}

export type SubflowEntryDecision =
  | { allowed: true; nextDepth: number }
  | { allowed: false; nextDepth: number; error: WorkflowRunError };

export function nextSubflowDepth(parentDepth: number): number {
  if (!Number.isInteger(parentDepth) || parentDepth < 0) {
    throw new WorkflowSemanticError({
      code: 'internal_error',
      message: `subflow parent depth must be a non-negative integer, got ${parentDepth}`,
      details: { kind: 'subflow_depth_invalid' },
    });
  }
  return parentDepth + 1;
}

export function enterSubflow(input: SubflowEntryInput): SubflowEntryDecision {
  const maxDepth = input.maxDepth ?? WORKFLOW_SUBFLOW_MAX_DEPTH;
  const nextDepth = nextSubflowDepth(input.parentDepth);
  if (nextDepth > maxDepth) {
    const error: WorkflowRunError = {
      code: 'subflow_depth_exceeded',
      message: `subflow "${input.node.id}" would run at depth ${nextDepth}, exceeding limit ${maxDepth}`,
      nodeId: input.node.id,
      details: { parentDepth: input.parentDepth, nextDepth, maxDepth },
    };
    if (input.pathKey !== undefined) {
      error.pathKey = input.pathKey;
    }
    return { allowed: false, nextDepth, error };
  }
  return { allowed: true, nextDepth };
}

export function resolveSubflowInputs(
  node: SubflowNode,
  context: WorkflowExpressionContext,
): Record<string, unknown> {
  const rendered = renderTemplatesDeep(node.inputs, context);
  if (rendered === null || typeof rendered !== 'object' || Array.isArray(rendered)) {
    return {};
  }
  return rendered as Record<string, unknown>;
}
