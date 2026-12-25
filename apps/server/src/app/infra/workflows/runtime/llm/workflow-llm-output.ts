import type { ModelBinding } from 'harnesys';
import type { WorkflowLlmStepOutput } from '../../../../domain/workflow/run/workflow-llm.port.ts';
import type { CompletedChunk } from './workflow-llm-call.ts';
import type { UsageAccumulator } from './workflow-llm-usage.ts';
import { normalizedUsageOf } from './workflow-llm-usage.ts';

export function llmOutputOf(
  binding: ModelBinding,
  completed: CompletedChunk,
  usage: UsageAccumulator,
  toolCalls: number,
): WorkflowLlmStepOutput {
  return {
    text: completed.text ?? '',
    ...(completed.structured === undefined ? {} : { structured: completed.structured }),
    model: { provider: binding.name, model: binding.model.name },
    usage: normalizedUsageOf(usage),
    toolCalls,
  };
}
