import type { WorkflowsPackPort } from 'harnesys';

let current: WorkflowsPackPort | undefined;

export function setWorkflowToolsDeps(port: WorkflowsPackPort): void {
  current = port;
}

export function workflowToolsDeps(): WorkflowsPackPort | undefined {
  return current;
}
