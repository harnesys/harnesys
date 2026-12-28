import type { MapperState } from './ag-ui.mapper.state.ts';
import type { AgUiEvent, AgUiInterrupt, AgUiTokenUsage } from './ag-ui.types.ts';

export function ensureStarted(state: MapperState, out: AgUiEvent[]): void {
  if (state.started) {
    return;
  }
  state.started = true;
  out.push({
    type: 'RUN_STARTED',
    threadId: state.threadId,
    runId: state.runId,
    protocolVersion: state.protocolVersion,
  });
}

export function closeText(state: MapperState, out: AgUiEvent[]): void {
  if (state.openTextId === null) {
    return;
  }
  out.push({ type: 'TEXT_MESSAGE_END', messageId: state.openTextId });
  state.openTextId = null;
}

export function closeReasoning(state: MapperState, out: AgUiEvent[]): void {
  if (state.openReasoningMessageId !== null) {
    out.push({ type: 'REASONING_MESSAGE_END', messageId: state.openReasoningMessageId });
    state.openReasoningMessageId = null;
  }
  if (state.openReasoningSpanId !== null) {
    out.push({ type: 'REASONING_END', messageId: state.openReasoningSpanId });
    state.openReasoningSpanId = null;
  }
}

export function closeTools(state: MapperState, out: AgUiEvent[]): void {
  for (const toolCallId of state.toolOrder) {
    const tool = state.tools.get(toolCallId);
    if (tool?.started === true && !tool.closed) {
      out.push({ type: 'TOOL_CALL_END', toolCallId: tool.id });
      tool.closed = true;
    }
  }
}

export function closeAll(state: MapperState, out: AgUiEvent[]): void {
  closeText(state, out);
  closeReasoning(state, out);
  closeTools(state, out);
  for (const stepName of state.openSteps) {
    out.push({ type: 'STEP_FINISHED', stepName });
  }
  state.openSteps.clear();
  for (const subagentRunId of state.activeSubagents.keys()) {
    out.push({ type: 'SUBAGENT_FINISHED', subagentRunId, outcome: { type: 'success' } });
  }
  state.activeSubagents.clear();
}

function usageEntries(state: MapperState): AgUiTokenUsage[] {
  const entries: AgUiTokenUsage[] = [];
  for (const acc of state.usage.values()) {
    entries.push({
      ...(acc.model === undefined ? {} : { model: acc.model }),
      inputTokens: acc.inputTokens,
      outputTokens: acc.outputTokens,
      totalTokens: acc.inputTokens + acc.outputTokens,
      ...(acc.reasoningTokens === undefined ? {} : { reasoningTokens: acc.reasoningTokens }),
      ...(acc.cachedInputTokens === undefined ? {} : { cachedInputTokens: acc.cachedInputTokens }),
      ...(acc.cacheWriteInputTokens === undefined
        ? {}
        : { cacheWriteInputTokens: acc.cacheWriteInputTokens }),
    });
  }
  return entries;
}

function pendingToolCalls(state: MapperState): string[] {
  return state.toolOrder.filter((toolCallId) => {
    const tool = state.tools.get(toolCallId);
    return tool?.started === true && !tool.resultSent;
  });
}

export function finishSuccess(state: MapperState, out: AgUiEvent[], result?: unknown): void {
  if (state.closed) {
    return;
  }
  ensureStarted(state, out);
  closeAll(state, out);
  const pending = pendingToolCalls(state);
  const outcome =
    pending.length > 0 ? { type: 'success' as const, pendingToolCallIds: pending } : undefined;
  const usage = usageEntries(state);
  state.closed = true;
  out.push({
    type: 'RUN_FINISHED',
    threadId: state.threadId,
    runId: state.runId,
    ...(result === undefined ? {} : { result }),
    ...(outcome === undefined ? {} : { outcome }),
    ...(usage.length > 0 ? { usage } : {}),
  });
}

export function finishInterrupt(
  state: MapperState,
  out: AgUiEvent[],
  interrupt: AgUiInterrupt,
): void {
  if (state.closed) {
    return;
  }
  ensureStarted(state, out);
  closeAll(state, out);
  const usage = usageEntries(state);
  state.closed = true;
  out.push({
    type: 'RUN_FINISHED',
    threadId: state.threadId,
    runId: state.runId,
    outcome: { type: 'interrupt', interrupts: [interrupt] },
    ...(usage.length > 0 ? { usage } : {}),
  });
}

export function finishCancelled(state: MapperState, out: AgUiEvent[]): void {
  if (state.closed) {
    return;
  }
  ensureStarted(state, out);
  closeAll(state, out);
  const usage = usageEntries(state);
  state.closed = true;
  out.push({
    type: 'RUN_FINISHED',
    threadId: state.threadId,
    runId: state.runId,
    outcome: { type: 'cancelled' },
    ...(usage.length > 0 ? { usage } : {}),
  });
}

export function finishError(
  state: MapperState,
  out: AgUiEvent[],
  message: string,
  code?: string,
): void {
  if (state.closed) {
    return;
  }
  ensureStarted(state, out);
  const usage = usageEntries(state);
  state.closed = true;
  out.push({
    type: 'RUN_ERROR',
    message,
    ...(code === undefined ? {} : { code }),
    ...(usage.length > 0 ? { usage } : {}),
  });
}
