import type { AgentGenerationSettings } from '@harnesys/contracts';
import {
  callModel,
  type ModelBinding,
  type ModelGatePorts,
  type StreamChunk,
  type ToolDefinition,
} from 'harnesys';
import type { WorkflowLlmStepRequest } from '../../../../domain/workflow/run/workflow-llm.port.ts';

export type CompletedChunk = Extract<StreamChunk, { type: 'completed' }>;

export interface ToolLoopMessage {
  role: 'user' | 'assistant' | 'tool';
  content?: unknown;
  reasoning?: string;
  toolCalls?: Array<{ name: string; args: unknown; id: string }>;
  toolCallId?: string;
  name?: string;
}

export interface LlmModelCallInput {
  request: WorkflowLlmStepRequest;
  binding: ModelBinding;
  names: string[];
  registry: Map<string, ToolDefinition>;
  gate: ModelGatePorts | undefined;
  signal: AbortSignal | undefined;
  messages: ToolLoopMessage[];
  outputSchema?: Record<string, unknown>;
}

export async function callLlmOnce(input: LlmModelCallInput): Promise<CompletedChunk> {
  const settings: { effort?: string; generation?: AgentGenerationSettings } = {};
  if (input.request.effort !== undefined) {
    settings.effort = input.request.effort;
  }
  if (input.request.generation !== undefined) {
    settings.generation = input.request.generation;
  }
  let completed: CompletedChunk | undefined;
  for await (const chunk of callModel({
    binding: input.binding,
    prompt: '',
    messages: input.messages,
    toolNames: input.names,
    signalOrRegistry: input.registry,
    ...(input.signal === undefined ? {} : { maybeSignal: input.signal }),
    ...(input.outputSchema === undefined ? {} : { outputSchema: input.outputSchema }),
    ...(Object.keys(settings).length === 0 ? {} : { settings }),
    runId: input.request.workflowRunId ?? input.request.runId,
    ...(input.gate === undefined ? {} : { gate: input.gate }),
  })) {
    if (chunk.type === 'completed') {
      completed = chunk;
    }
  }
  if (completed === undefined) {
    throw new Error('model stream ended without a completion chunk');
  }
  return completed;
}
