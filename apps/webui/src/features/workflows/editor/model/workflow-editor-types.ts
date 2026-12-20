import type { WorkflowBudget, WorkflowNode, WorkflowRetry } from '@harnesys/contracts';

export interface WorkflowAgentOption {
  id: string;
  name: string;
}

export interface WorkflowOption {
  id: string;
  name: string;
}

export interface WorkflowInspectorOption extends WorkflowAgentOption {}

export interface WorkflowRetryPatch {
  retry?: WorkflowRetry;
}

export type WorkflowBudgetPatch = WorkflowBudget;

export type WorkflowNodeUpdate<T extends WorkflowNode = WorkflowNode> = (node: T) => void;
