import type { WorkflowJsonSchema, WorkflowMeta, WorkflowSpec } from '@harnesys/contracts';

export function updateWorkflowMeta(spec: WorkflowSpec, patch: Partial<WorkflowMeta>): WorkflowSpec {
  return { ...spec, meta: { ...spec.meta, ...patch } };
}

export function updateWorkflowSchema(
  spec: WorkflowSpec,
  key: 'inputs' | 'outputs',
  schema: WorkflowJsonSchema,
): WorkflowSpec {
  return { ...spec, [key]: schema };
}
