import type { WorkflowsPackPort } from 'harnesys';

let current: WorkflowsPackPort | undefined;

export function setWorkflowToolsDeps(port: WorkflowsPackPort | undefined): void {
  current = port;
}

export function workflowToolsDeps(): WorkflowsPackPort | undefined {
  return current;
}
