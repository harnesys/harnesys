import type { WorkflowToolErrorResult } from './errors.ts';

interface ZodLikeIssue {
  path: readonly PropertyKey[];
  message: string;
  code?: string;
}

function pathOf(issue: ZodLikeIssue): string {
  const path = issue.path.map(String).join('.');
  return path.length === 0 ? 'input' : path;
}

export function invalidWorkflowInput(
  toolName: string,
  issues: readonly ZodLikeIssue[],
): WorkflowToolErrorResult {
  const details = issues.map((issue) => `${pathOf(issue)}: ${issue.message}`).join('; ');
  return {
    error: `${toolName}: invalid input: ${details}`,
    code: 'workflow_input_invalid',
    action: 'Fix the listed input fields and retry the call.',
    details: {
      issues: issues.map((issue) => ({
        path: issue.path.map((part) => (typeof part === 'number' ? part : String(part))),
        message: issue.message,
        ...(issue.code === undefined ? {} : { code: issue.code }),
      })),
    },
  };
}

export function validationFailedResult(
  message: string,
  issues: unknown[],
  pathPrefix: Array<string | number> = [],
): WorkflowToolErrorResult & { issues: unknown[] } {
  const prefixed =
    pathPrefix.length === 0
      ? issues
      : issues.map((issue) => {
          if (typeof issue !== 'object' || issue === null) {
            return issue;
          }
          const entry = issue as { path?: unknown };
          return {
            ...entry,
            path: [...pathPrefix, ...(Array.isArray(entry.path) ? entry.path : [])],
          };
        });
  return {
    error: `workflow_validation_failed: ${message}`,
    code: 'workflow_validation_failed',
    action:
      'Fix every issue in issues[] (each carries path, code, message and an action), then call workflow_def action "validate" again before saving or publishing.',
    details: {
      code: 'workflow_validation_failed',
      issues: prefixed,
    },
    issues: prefixed,
  };
}
