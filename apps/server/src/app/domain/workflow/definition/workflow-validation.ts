import {
  type WorkflowSpec,
  WorkflowSpecSchema,
  type WorkflowValidationIssue,
} from '@harnesys/contracts';
import type { ZodError } from 'zod';
import { WorkflowValidation } from './workflow-definition.error.ts';

export function workflowIssuesFromZod(error: ZodError): WorkflowValidationIssue[] {
  return error.issues.map((issue) => ({
    path: issue.path.map((part): string | number =>
      typeof part === 'number' ? part : String(part),
    ),
    code: issue.code,
    message: issue.message,
    severity: 'error' as const,
  }));
}

export function normalizeWorkflowSpec(spec: unknown): WorkflowSpec {
  const parsed = WorkflowSpecSchema.safeParse(spec);
  if (!parsed.success) {
    throw new WorkflowValidation('spec_invalid', {
      issues: workflowIssuesFromZod(parsed.error),
    });
  }
  return parsed.data;
}
