import type { WorkflowRunError } from '@harnesys/contracts';
import { sha256Hex } from 'harnesys';
import type { WorkflowExecutionSession } from './workflow-execution.session.ts';
import { scopeOutcomeOf } from './workflow-scope-outcome.ts';

export function outcomeOfScope(session: WorkflowExecutionSession, prefix: string) {
  return scopeOutcomeOf(session, prefix);
}

export function containerItemFailure(error: WorkflowRunError): {
  ok: false;
  error: WorkflowRunError;
} {
  return { ok: false, error };
}

export function hashContainerKey(text: string): string {
  return sha256Hex(text);
}
