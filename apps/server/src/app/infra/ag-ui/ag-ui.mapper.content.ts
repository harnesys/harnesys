import type { SessionEvent } from 'harnesys';
import { closeReasoning, closeText, ensureStarted } from './ag-ui.mapper.finish.ts';
import { type MapperState, nextId } from './ag-ui.mapper.state.ts';
import { onTool } from './ag-ui.mapper.tools.ts';
import type { AgUiEvent, AgUiInterrupt } from './ag-ui.types.ts';

export type TextDeltaEvent = Extract<SessionEvent, { type: 'text-delta' }>;
export type ReasoningStartEvent = Extract<SessionEvent, { type: 'reasoning-start' }>;
export type ReasoningDeltaEvent = Extract<SessionEvent, { type: 'reasoning-delta' }>;
export type ReasoningEndEvent = Extract<SessionEvent, { type: 'reasoning-end' }>;
type UsageEvent = Extract<SessionEvent, { type: 'model.usage' }>;
export type AskEvent = Extract<SessionEvent, { type: 'ask' }>;
type HitlAnswerEvent = Extract<SessionEvent, { type: 'hitl.answer' }>;

export function emitText(state: MapperState, out: AgUiEvent[], text: string, id?: string): void {
  ensureStarted(state, out);
  closeReasoning(state, out);
  const providedId = id !== undefined && id.length > 0 ? id : null;
  if (state.openTextId !== null && providedId !== null && providedId !== state.openTextId) {
    closeText(state, out);
  }
  if (state.openTextId === null) {
    state.openTextId = providedId ?? nextId(state, 'msg');
    out.push({ type: 'TEXT_MESSAGE_START', messageId: state.openTextId, role: 'assistant' });
  }
  out.push({ type: 'TEXT_MESSAGE_CONTENT', messageId: state.openTextId, delta: text });
  state.sawTextDelta = true;
}

function startReasoning(state: MapperState, out: AgUiEvent[], id: string): void {
  ensureStarted(state, out);
  closeText(state, out);
  closeReasoning(state, out);
  out.push({ type: 'REASONING_START', messageId: id });
  out.push({ type: 'REASONING_MESSAGE_START', messageId: id, role: 'reasoning' });
  state.openReasoningSpanId = id;
  state.openReasoningMessageId = id;
}

function onReasoningStart(state: MapperState, event: ReasoningStartEvent, out: AgUiEvent[]): void {
  startReasoning(state, out, event.id.length > 0 ? event.id : nextId(state, 'reasoning'));
}

function onReasoningDelta(state: MapperState, event: ReasoningDeltaEvent, out: AgUiEvent[]): void {
  const providedId = event.id !== undefined && event.id.length > 0 ? event.id : null;
  if (
    state.openReasoningSpanId === null ||
    (providedId !== null && providedId !== state.openReasoningSpanId)
  ) {
    startReasoning(state, out, providedId ?? nextId(state, 'reasoning'));
  }
  const messageId =
    state.openReasoningMessageId ?? state.openReasoningSpanId ?? nextId(state, 'reasoning');
  out.push({ type: 'REASONING_MESSAGE_CONTENT', messageId, delta: event.text });
}

function onReasoningEnd(state: MapperState, event: ReasoningEndEvent, out: AgUiEvent[]): void {
  if (state.openReasoningSpanId === null) {
    return;
  }
  if (event.id.length > 0 && event.id !== state.openReasoningSpanId) {
    return;
  }
  closeReasoning(state, out);
}

function addOptional(current: number | undefined, value: number | undefined): number | undefined {
  if (value === undefined) {
    return current;
  }
  return (current ?? 0) + value;
}

function onUsage(state: MapperState, event: UsageEvent): void {
  const model = event.usage.model || event.usage.modelId || undefined;
  const key = model ?? '';
  const acc = state.usage.get(key) ?? {
    ...(model === undefined ? {} : { model }),
    inputTokens: 0,
    outputTokens: 0,
  };
  acc.inputTokens += event.usage.promptTokens ?? 0;
  acc.outputTokens += event.usage.generatedTokens ?? 0;
  acc.reasoningTokens = addOptional(acc.reasoningTokens, event.usage.reasoningTokens);
  acc.cachedInputTokens = addOptional(acc.cachedInputTokens, event.usage.cacheReadTokens);
  acc.cacheWriteInputTokens = addOptional(acc.cacheWriteInputTokens, event.usage.cacheWriteTokens);
  state.usage.set(key, acc);
}

export function interruptOf(event: AskEvent): AgUiInterrupt {
  const toolSuffix =
    event.tool !== undefined
      ? `Approve tool call: ${event.tool.name}`
      : `Input required: ${event.source}`;
  const interrupt: AgUiInterrupt = {
    id: event.askId,
    reason: event.source,
    message: event.prompt ?? toolSuffix,
    responseSchema: { ...event.schema },
  };
  if (event.tool !== undefined && event.tool.toolCallId.length > 0) {
    interrupt.toolCallId = event.tool.toolCallId;
  }
  const metadata: Record<string, unknown> = {};
  if (event.budget !== undefined) {
    metadata.budget = event.budget;
  }
  if (event.tool?.subject !== undefined) {
    metadata.toolSubject = event.tool.subject;
  }
  if (Object.keys(metadata).length > 0) {
    interrupt.metadata = metadata;
  }
  return interrupt;
}

function onHitlAnswer(state: MapperState, event: HitlAnswerEvent, out: AgUiEvent[]): void {
  ensureStarted(state, out);
  out.push({
    type: 'CUSTOM',
    name: 'harness.hitl.answer',
    value: {
      interruptId: event.interruptId,
      ...(event.payload === undefined ? {} : { payload: event.payload }),
      ...(event.rejected === true ? { rejected: true } : {}),
      ...(event.note === undefined ? {} : { note: event.note }),
    },
  });
}

function onContentEvent(state: MapperState, event: SessionEvent): AgUiEvent[] | null {
  const out: AgUiEvent[] = [];
  if (event.type === 'text-delta') {
    emitText(state, out, event.text, event.id);
    return out;
  }
  if (event.type === 'reasoning-start') {
    onReasoningStart(state, event, out);
    return out;
  }
  if (event.type === 'reasoning-delta') {
    onReasoningDelta(state, event, out);
    return out;
  }
  if (event.type === 'reasoning-end') {
    onReasoningEnd(state, event, out);
    return out;
  }
  if (event.type === 'tool') {
    onTool(state, event, out);
    return out;
  }
  if (event.type === 'model.usage') {
    onUsage(state, event);
    return out;
  }
  if (event.type === 'hitl.answer') {
    onHitlAnswer(state, event, out);
    return out;
  }
  return null;
}

export { onContentEvent };
