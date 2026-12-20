import type {
  WorkflowHandle,
  WorkflowRunError,
  WorkflowStopReason,
} from '@harnesys/contracts';
import type { CompiledWorkflowGraph, WorkflowExpressionContext } from 'harnesys';
import type { RunBlockedOutcome } from './workflow-node-context.ts';
import type { WorkflowExecutionSession } from './workflow-execution.session.ts';

export interface RunGraphInput {
  session: WorkflowExecutionSession;
  graph: CompiledWorkflowGraph;
  scopePrefix: string;
  expressionContext: WorkflowExpressionContext;
  lastOutput?: unknown;
}

export type GraphResult =
  | { kind: 'ok'; output: unknown; handle?: WorkflowHandle }
  | {
      kind: 'failed';
      error: WorkflowRunError;
      handle: 'error' | 'fail';
      stopReason?: WorkflowStopReason;
      cancelRun?: boolean;
    }
  | { kind: 'cancelled'; error?: WorkflowRunError }
  | { kind: 'indeterminate'; error: WorkflowRunError }
  | { kind: 'pending' }
  | RunBlockedOutcome;
