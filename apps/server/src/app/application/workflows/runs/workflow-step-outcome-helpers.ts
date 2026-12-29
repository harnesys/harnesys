import type { WorkflowErrorCode, WorkflowNode } from '@harnesys/contracts';
import type { WorkflowFailureKind } from 'harnesys';
import type { WorkflowAttemptRecord } from '../../../domain/workflow/run/workflow-run.ts';
import type { AttemptUsagePatch } from './workflow-node-context.ts';

export function invalidOutputCodeOf(node: WorkflowNode): WorkflowErrorCode {
  if (node.type === 'agent') {
    return 'agent_invalid_output';
  }
  if (node.type === 'llm') {
    return 'llm_invalid_output';
  }
  if (node.type === 'transform') {
    return 'transform_failed';
  }
  if (node.type === 'http') {
    return 'http_invalid_output';
  }
  if (node.type === 'tool') {
    return 'tool_invalid_output';
  }
  return 'script_failed';
}

export function failureKindOfAttempt(
  attempt: WorkflowAttemptRecord,
): WorkflowFailureKind | undefined {
  if (attempt.status === 'failed') {
    const code = attempt.error?.code;
    return code === 'agent_invalid_output' ||
      code === 'schema_repair_exhausted' ||
      code === 'llm_invalid_output' ||
      code === 'llm_truncated' ||
      code === 'http_invalid_output' ||
      code === 'tool_invalid_output'
      ? 'invalid-output'
      : 'failed';
  }
  if (attempt.status === 'timeout') {
    return 'timeout';
  }
  if (attempt.status === 'stalled') {
    return 'stalled';
  }
  if (attempt.status === 'indeterminate') {
    return 'indeterminate';
  }
  return undefined;
}

export function usagePatch(usage: AttemptUsagePatch | undefined) {
  if (usage === undefined) {
    return {};
  }
  return {
    costUsd: usage.costUsd ?? 0,
    tokens: usage.tokens ?? 0,
    cacheReadTokens: usage.cacheReadTokens ?? 0,
    cacheWriteTokens: usage.cacheWriteTokens ?? 0,
  };
}
