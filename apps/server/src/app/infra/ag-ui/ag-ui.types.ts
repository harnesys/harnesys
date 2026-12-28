import { z } from 'zod';

export const AG_UI_PROTOCOL_VERSION = '1.0';

export const AgUiContentPartSchema = z
  .object({
    type: z.string(),
    text: z.string().optional(),
  })
  .passthrough();

export const AgUiMessageSchema = z
  .object({
    id: z.string().optional(),
    role: z.string(),
    content: z.union([z.string(), z.array(AgUiContentPartSchema)]).optional(),
    name: z.string().optional(),
    toolCallId: z.string().optional(),
  })
  .passthrough();

export const AgUiToolSchema = z
  .object({
    name: z.string(),
    description: z.string().optional(),
    parameters: z.unknown().optional(),
  })
  .passthrough();

export const AgUiContextSchema = z
  .object({
    description: z.string().optional(),
    value: z.string().optional(),
  })
  .passthrough();

export const AgUiResumeEntrySchema = z
  .object({
    interruptId: z.string().min(1),
    status: z.enum(['resolved', 'cancelled']),
    payload: z.unknown().optional(),
    metadata: z.record(z.string(), z.unknown()).optional(),
  })
  .passthrough();

/**
 * AG-UI 1.0 RunAgentInput. AG-UI 1.0 marks threadId/runId/messages required;
 * threadId and runId are accepted as optional here because Harnesys can mint
 * both when a client omits them (the resolved values are returned on
 * RUN_STARTED).
 */
export const AgUiRunAgentInputSchema = z
  .object({
    threadId: z.string().min(1).optional(),
    runId: z.string().min(1).optional(),
    protocolVersion: z.string().optional(),
    parentRunId: z.string().optional(),
    state: z.unknown().optional(),
    messages: z.array(AgUiMessageSchema),
    tools: z.array(AgUiToolSchema).optional(),
    context: z.array(AgUiContextSchema).optional(),
    forwardedProps: z.unknown().optional(),
    resume: z.array(AgUiResumeEntrySchema).optional(),
  })
  .passthrough();

export type AgUiMessage = z.infer<typeof AgUiMessageSchema>;
export type AgUiResumeEntry = z.infer<typeof AgUiResumeEntrySchema>;
export type AgUiRunAgentInput = z.infer<typeof AgUiRunAgentInputSchema>;

export interface AgUiTokenUsage {
  provider?: string;
  model?: string;
  inputTokens?: number;
  outputTokens?: number;
  totalTokens?: number;
  reasoningTokens?: number;
  cachedInputTokens?: number;
  cacheWriteInputTokens?: number;
}

export interface AgUiInterrupt {
  id: string;
  reason: string;
  message?: string;
  toolCallId?: string;
  responseSchema?: Record<string, unknown>;
  expiresAt?: string;
  metadata?: Record<string, unknown>;
  subagentRunId?: string;
}

export interface AgUiRunFinishedSuccessOutcome {
  type: 'success';
  pendingToolCallIds?: string[];
}

export interface AgUiRunFinishedInterruptOutcome {
  type: 'interrupt';
  interrupts: AgUiInterrupt[];
}

export interface AgUiRunFinishedCancelledOutcome {
  type: 'cancelled';
}

export type AgUiRunFinishedOutcome =
  | AgUiRunFinishedSuccessOutcome
  | AgUiRunFinishedInterruptOutcome
  | AgUiRunFinishedCancelledOutcome;

export interface AgUiSubagentFinishedOutcome {
  type: 'success' | 'suspended';
  interruptIds?: string[];
}

export interface AgUiJsonPatchOperation {
  op: 'add' | 'remove' | 'replace' | 'move' | 'copy' | 'test';
  path: string;
  value?: unknown;
  from?: string;
}

export interface AgUiBaseEvent {
  timestamp?: number;
  rawEvent?: unknown;
  metadata?: Record<string, unknown>;
  subagentRunId?: string;
}

export interface AgUiRunStartedEvent extends AgUiBaseEvent {
  type: 'RUN_STARTED';
  threadId: string;
  runId: string;
  protocolVersion?: string;
  parentRunId?: string;
  input?: AgUiRunAgentInput;
}

export interface AgUiRunFinishedEvent extends AgUiBaseEvent {
  type: 'RUN_FINISHED';
  threadId: string;
  runId: string;
  result?: unknown;
  outcome?: AgUiRunFinishedOutcome;
  usage?: AgUiTokenUsage[];
}

export interface AgUiRunErrorEvent extends AgUiBaseEvent {
  type: 'RUN_ERROR';
  message: string;
  code?: string;
  usage?: AgUiTokenUsage[];
}

export interface AgUiStepStartedEvent extends AgUiBaseEvent {
  type: 'STEP_STARTED';
  stepName: string;
}

export interface AgUiStepFinishedEvent extends AgUiBaseEvent {
  type: 'STEP_FINISHED';
  stepName: string;
}

export interface AgUiTextMessageStartEvent extends AgUiBaseEvent {
  type: 'TEXT_MESSAGE_START';
  messageId: string;
  role: 'assistant';
  name?: string;
}

export interface AgUiTextMessageContentEvent extends AgUiBaseEvent {
  type: 'TEXT_MESSAGE_CONTENT';
  messageId: string;
  delta: string;
}

export interface AgUiTextMessageEndEvent extends AgUiBaseEvent {
  type: 'TEXT_MESSAGE_END';
  messageId: string;
}

export interface AgUiToolCallStartEvent extends AgUiBaseEvent {
  type: 'TOOL_CALL_START';
  toolCallId: string;
  toolCallName: string;
  parentMessageId?: string;
}

export interface AgUiToolCallArgsEvent extends AgUiBaseEvent {
  type: 'TOOL_CALL_ARGS';
  toolCallId: string;
  delta: string;
}

export interface AgUiToolCallEndEvent extends AgUiBaseEvent {
  type: 'TOOL_CALL_END';
  toolCallId: string;
}

export interface AgUiToolCallResultEvent extends AgUiBaseEvent {
  type: 'TOOL_CALL_RESULT';
  messageId: string;
  toolCallId: string;
  content: string;
  role?: 'tool';
}

export interface AgUiStateSnapshotEvent extends AgUiBaseEvent {
  type: 'STATE_SNAPSHOT';
  snapshot: unknown;
}

export interface AgUiStateDeltaEvent extends AgUiBaseEvent {
  type: 'STATE_DELTA';
  delta: AgUiJsonPatchOperation[];
}

export interface AgUiReasoningStartEvent extends AgUiBaseEvent {
  type: 'REASONING_START';
  messageId: string;
}

export interface AgUiReasoningMessageStartEvent extends AgUiBaseEvent {
  type: 'REASONING_MESSAGE_START';
  messageId: string;
  role: 'reasoning';
}

export interface AgUiReasoningMessageContentEvent extends AgUiBaseEvent {
  type: 'REASONING_MESSAGE_CONTENT';
  messageId: string;
  delta: string;
}

export interface AgUiReasoningMessageEndEvent extends AgUiBaseEvent {
  type: 'REASONING_MESSAGE_END';
  messageId: string;
}

export interface AgUiReasoningEndEvent extends AgUiBaseEvent {
  type: 'REASONING_END';
  messageId: string;
}

export interface AgUiSubagentStartedEvent extends AgUiBaseEvent {
  type: 'SUBAGENT_STARTED';
  subagentRunId: string;
  name: string;
  description?: string;
  parentSubagentRunId?: string;
  parentToolCallId?: string;
  parentMessageId?: string;
}

export interface AgUiSubagentFinishedEvent extends AgUiBaseEvent {
  type: 'SUBAGENT_FINISHED';
  subagentRunId: string;
  result?: unknown;
  outcome?: AgUiSubagentFinishedOutcome;
}

export interface AgUiSubagentErrorEvent extends AgUiBaseEvent {
  type: 'SUBAGENT_ERROR';
  subagentRunId: string;
  message: string;
  code?: string;
}

export interface AgUiCustomEvent extends AgUiBaseEvent {
  type: 'CUSTOM';
  name: string;
  value: unknown;
}

export interface AgUiRawEvent extends AgUiBaseEvent {
  type: 'RAW';
  event: unknown;
  source?: string;
}

export type AgUiEvent =
  | AgUiRunStartedEvent
  | AgUiRunFinishedEvent
  | AgUiRunErrorEvent
  | AgUiStepStartedEvent
  | AgUiStepFinishedEvent
  | AgUiTextMessageStartEvent
  | AgUiTextMessageContentEvent
  | AgUiTextMessageEndEvent
  | AgUiToolCallStartEvent
  | AgUiToolCallArgsEvent
  | AgUiToolCallEndEvent
  | AgUiToolCallResultEvent
  | AgUiStateSnapshotEvent
  | AgUiStateDeltaEvent
  | AgUiReasoningStartEvent
  | AgUiReasoningMessageStartEvent
  | AgUiReasoningMessageContentEvent
  | AgUiReasoningMessageEndEvent
  | AgUiReasoningEndEvent
  | AgUiSubagentStartedEvent
  | AgUiSubagentFinishedEvent
  | AgUiSubagentErrorEvent
  | AgUiCustomEvent
  | AgUiRawEvent;
