import type { WorkflowValidationIssue } from '@harnesys/contracts';

export type IssuePath = Array<string | number>;

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function addValidationIssue(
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
  const issue: WorkflowValidationIssue = {
    path: input.path,
    code: input.code,
    message: input.message,
    severity: input.severity ?? 'error',
  };
  if (input.nodeId !== undefined) {
    issue.nodeId = input.nodeId;
  }
  if (input.action !== undefined) {
    issue.action = input.action;
  }
  issues.push(issue);
}
