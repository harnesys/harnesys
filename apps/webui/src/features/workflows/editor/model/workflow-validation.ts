import {
  validateWorkflowSpec,
  type WorkflowSpec,
  type WorkflowValidationIssue,
} from '@harnesys/contracts';
import type { WorkflowCanvasIssueInput } from '@/features/workflows/common';

export interface WorkflowValidationSummary {
  issues: WorkflowValidationIssue[];
  canvasIssues: WorkflowCanvasIssueInput[];
  errors: number;
  warnings: number;
}

function nodeIdFromPath(spec: WorkflowSpec, issue: WorkflowValidationIssue): string | undefined {
  if (issue.nodeId !== undefined) {
    return issue.nodeId;
  }
  const path = issue.path;
  if (
    path.length >= 3 &&
    path[0] === 'graph' &&
    path[1] === 'nodes' &&
    typeof path[2] === 'number'
  ) {
    return spec.graph.nodes[path[2]]?.id;
  }
  return undefined;
}

export function mapValidationIssuesToCanvas(
  spec: WorkflowSpec,
  issues: readonly WorkflowValidationIssue[],
): WorkflowCanvasIssueInput[] {
  return issues.map((issue) => {
    const nodeId = nodeIdFromPath(spec, issue);
    return {
      message: issue.message,
      severity: issue.severity,
      ...(nodeId === undefined ? {} : { nodeId }),
      ...(issue.path.length > 0 ? { path: issue.path } : {}),
    };
  });
}

export function localWorkflowValidation(spec: WorkflowSpec): WorkflowValidationIssue[] {
  return validateWorkflowSpec(spec).issues;
}

export function summarizeWorkflowValidation(
  spec: WorkflowSpec,
  issues: readonly WorkflowValidationIssue[],
): WorkflowValidationSummary {
  const errors = issues.filter((issue) => issue.severity === 'error').length;
  return {
    issues: [...issues],
    canvasIssues: mapValidationIssuesToCanvas(spec, issues),
    errors,
    warnings: issues.length - errors,
  };
}
