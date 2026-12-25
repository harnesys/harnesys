import { z } from 'zod';
import { WorkflowNodeIdSchema, WorkflowPathKeySchema } from './workflows-common.ts';

export const WorkflowLlmTraceTargetSchema = z.object({
  pathKey: WorkflowPathKeySchema,
  nodeId: WorkflowNodeIdSchema,
  attempt: z.number().int().positive(),
  callIndex: z.number().int().nonnegative(),
});
export type WorkflowLlmTraceTarget = z.infer<typeof WorkflowLlmTraceTargetSchema>;

export const WorkflowLlmTraceModelSchema = z.object({
  provider: z.string().min(1),
  model: z.string().min(1),
});
export type WorkflowLlmTraceModel = z.infer<typeof WorkflowLlmTraceModelSchema>;

export const WorkflowLlmTraceUsageSchema = z.object({
  inputTokens: z.number().int().nonnegative().default(0),
  outputTokens: z.number().int().nonnegative().default(0),
  totalTokens: z.number().int().nonnegative().default(0),
  cacheReadTokens: z.number().int().nonnegative().default(0),
  cacheWriteTokens: z.number().int().nonnegative().default(0),
  reasoningTokens: z.number().int().nonnegative().default(0),
  cost: z.number().finite().nonnegative().optional(),
});
export type WorkflowLlmTraceUsage = z.infer<typeof WorkflowLlmTraceUsageSchema>;

export const WorkflowLlmCallStartedPayloadSchema = WorkflowLlmTraceTargetSchema.extend({
  model: WorkflowLlmTraceModelSchema,
  startedAt: z.string().min(1),
}).strict();
export type WorkflowLlmCallStartedPayload = z.infer<typeof WorkflowLlmCallStartedPayloadSchema>;

export const WorkflowLlmCallCompletedPayloadSchema = WorkflowLlmCallStartedPayloadSchema.extend({
  status: z.enum(['completed', 'failed']),
  finishReason: z.string().nullable().default(null),
  text: z.string().nullable().default(null),
  reasoning: z.string().nullable().default(null),
  error: z.string().nullable().default(null),
  durationMs: z.number().int().nonnegative().default(0),
  usage: WorkflowLlmTraceUsageSchema,
  toolCallCount: z.number().int().nonnegative().default(0),
}).strict();
export type WorkflowLlmCallCompletedPayload = z.infer<typeof WorkflowLlmCallCompletedPayloadSchema>;

export const WorkflowLlmToolStartedPayloadSchema = WorkflowLlmTraceTargetSchema.extend({
  toolCallId: z.string().min(1),
  name: z.string().min(1),
  input: z.unknown().optional(),
  startedAt: z.string().min(1),
}).strict();
export type WorkflowLlmToolStartedPayload = z.infer<typeof WorkflowLlmToolStartedPayloadSchema>;

export const WorkflowLlmToolCompletedPayloadSchema = WorkflowLlmToolStartedPayloadSchema.extend({
  status: z.enum(['completed', 'failed', 'skipped']),
  output: z.unknown().optional(),
  error: z.string().nullable().default(null),
  durationMs: z.number().int().nonnegative().default(0),
}).strict();
export type WorkflowLlmToolCompletedPayload = z.infer<typeof WorkflowLlmToolCompletedPayloadSchema>;

export const WorkflowLlmCallSchema = z.object({
  index: z.number().int().nonnegative(),
  model: z.string().nullable().default(null),
  status: z.enum(['running', 'completed', 'failed']).optional(),
  promptTokens: z.number().int().nonnegative().default(0),
  outputTokens: z.number().int().nonnegative().default(0),
  cacheReadTokens: z.number().int().nonnegative().default(0),
  cacheWriteTokens: z.number().int().nonnegative().default(0),
  reasoningTokens: z.number().int().nonnegative().default(0),
  durationMs: z.number().nullable().default(null),
  costUsd: z.number().nullable().default(null),
  finishReason: z.string().nullable().default(null),
  text: z.string().nullable().default(null),
  reasoning: z.string().nullable().optional(),
  error: z.string().nullable().optional(),
  startedAt: z.string().nullable().default(null),
});
export type WorkflowLlmCall = z.infer<typeof WorkflowLlmCallSchema>;
export const WorkflowAgentLlmCallSchema = WorkflowLlmCallSchema;
export type WorkflowAgentLlmCall = WorkflowLlmCall;

export const WorkflowLlmToolCallSchema = z.object({
  toolCallId: z.string(),
  name: z.string(),
  status: z.enum(['requested', 'running', 'completed', 'failed', 'skipped']),
  callIndex: z.number().int().nonnegative().optional(),
  input: z.unknown().optional(),
  output: z.unknown().optional(),
  error: z.string().nullable().default(null),
  sideEffect: z.string().nullable().default(null),
  durationMs: z.number().nullable().default(null),
  at: z.string().nullable().default(null),
});
export type WorkflowLlmToolCall = z.infer<typeof WorkflowLlmToolCallSchema>;
export const WorkflowAgentToolCallSchema = WorkflowLlmToolCallSchema;
export type WorkflowAgentToolCall = WorkflowLlmToolCall;

export const WorkflowStepLlmTraceSchema = z.object({
  modelCallCount: z.number().int().nonnegative().default(0),
  toolCallCount: z.number().int().nonnegative().default(0),
  llmCalls: z.array(WorkflowLlmCallSchema).default([]),
  toolCalls: z.array(WorkflowLlmToolCallSchema).default([]),
});
export type WorkflowStepLlmTrace = z.infer<typeof WorkflowStepLlmTraceSchema>;
