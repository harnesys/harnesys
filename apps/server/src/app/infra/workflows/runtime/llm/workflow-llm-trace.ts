import type {
  WorkflowLlmStepRequest,
  WorkflowLlmTraceEvent,
} from '../../../../domain/workflow/run/workflow-llm.port.ts';

export async function emitLlmTrace(
  request: WorkflowLlmStepRequest,
  event: WorkflowLlmTraceEvent,
): Promise<void> {
  await request.onTrace?.(event);
}
