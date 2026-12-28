import type { SessionEvent } from 'harnesys';
import { emitText, interruptOf, onContentEvent } from './ag-ui.mapper.content.ts';
import {
  ensureStarted,
  finishCancelled,
  finishError,
  finishInterrupt,
  finishSuccess,
} from './ag-ui.mapper.finish.ts';
import type { MapperState } from './ag-ui.mapper.state.ts';
import type { AgUiEvent } from './ag-ui.types.ts';

type RunCompletedEvent = Extract<SessionEvent, { type: 'run.completed' }>;
type DoneEvent = Extract<SessionEvent, { type: 'done' }>;
type RunFailedEvent = Extract<SessionEvent, { type: 'run.failed' }>;
type ErrorEvent = Extract<SessionEvent, { type: 'error' }>;
type AgentEvent = Extract<
  SessionEvent,
  { type: 'agent.spawned' | 'agent.completed' | 'agent.failed' }
>;
type MapStepEvent = Extract<SessionEvent, { type: 'map.started' | 'map.completed' }>;
type GraphTraceEvent = Extract<SessionEvent, { type: 'graph.trace' }>;

export interface AgUiFinishOptions {
  message?: string;
  interruptId?: string;
}

function emitFinalText(state: MapperState, out: AgUiEvent[], text: string | undefined): void {
  if (text !== undefined && text.length > 0 && !state.sawTextDelta) {
    emitText(state, out, text);
  }
}

function onRunCompleted(
  state: MapperState,
  event: RunCompletedEvent | DoneEvent,
  out: AgUiEvent[],
): AgUiEvent[] {
  ensureStarted(state, out);
  emitFinalText(state, out, event.text);
  finishSuccess(state, out);
  return out;
}

function onRunFailed(state: MapperState, event: RunFailedEvent, out: AgUiEvent[]): AgUiEvent[] {
  ensureStarted(state, out);
  emitFinalText(state, out, event.text);
  finishError(state, out, event.message, event.code);
  return out;
}

function onError(state: MapperState, event: ErrorEvent, out: AgUiEvent[]): AgUiEvent[] {
  ensureStarted(state, out);
  if (event.code === 'cancelled') {
    finishCancelled(state, out);
  } else {
    finishError(state, out, event.message, event.code);
  }
  return out;
}

function onAskLifecycle(
  state: MapperState,
  out: AgUiEvent[],
  event: Extract<SessionEvent, { type: 'ask' }>,
): AgUiEvent[] {
  ensureStarted(state, out);
  finishInterrupt(state, out, interruptOf(event));
  return out;
}

function onLifecycleEvent(state: MapperState, event: SessionEvent): AgUiEvent[] | null {
  const out: AgUiEvent[] = [];
  if (event.type === 'run.started') {
    ensureStarted(state, out);
    return out;
  }
  if (event.type === 'run.completed' || event.type === 'done') {
    return onRunCompleted(state, event, out);
  }
  if (event.type === 'run.cancelled') {
    ensureStarted(state, out);
    finishCancelled(state, out);
    return out;
  }
  if (event.type === 'run.failed') {
    return onRunFailed(state, event, out);
  }
  if (event.type === 'error') {
    return onError(state, event, out);
  }
  if (event.type === 'ask') {
    return onAskLifecycle(state, out, event);
  }
  if (event.type === 'run.resumed') {
    ensureStarted(state, out);
    out.push({ type: 'CUSTOM', name: 'harness.run.resumed', value: { message: event.message } });
    return out;
  }
  if (event.type === 'run.notice') {
    ensureStarted(state, out);
    out.push({
      type: 'CUSTOM',
      name: 'harness.run.notice',
      value: { code: event.code, message: event.message },
    });
    return out;
  }
  return null;
}

function ensureSubagentStarted(
  state: MapperState,
  out: AgUiEvent[],
  spawnId: string,
  agentId: string,
): void {
  if (state.activeSubagents.has(spawnId)) {
    return;
  }
  state.activeSubagents.set(spawnId, agentId);
  out.push({ type: 'SUBAGENT_STARTED', subagentRunId: spawnId, name: agentId });
}

function onAgentEvent(state: MapperState, event: AgentEvent, out: AgUiEvent[]): AgUiEvent[] {
  ensureStarted(state, out);
  const spawnId = event.spawnId.length > 0 ? event.spawnId : event.agentId;
  if (event.type === 'agent.spawned') {
    if (!state.activeSubagents.has(spawnId)) {
      state.activeSubagents.set(spawnId, event.agentId);
      out.push({
        type: 'SUBAGENT_STARTED',
        subagentRunId: spawnId,
        name: event.agentId,
        ...(typeof event.taskInput === 'string' ? { description: event.taskInput } : {}),
      });
    }
    return out;
  }
  ensureSubagentStarted(state, out, spawnId, event.agentId);
  state.activeSubagents.delete(spawnId);
  if (event.type === 'agent.completed') {
    out.push({
      type: 'SUBAGENT_FINISHED',
      subagentRunId: spawnId,
      outcome: { type: 'success' },
    });
    return out;
  }
  out.push({
    type: 'SUBAGENT_ERROR',
    subagentRunId: spawnId,
    message: event.message ?? 'subagent failed',
    ...(event.code === undefined ? {} : { code: event.code }),
  });
  return out;
}

function stepActionOf(
  event: MapStepEvent | GraphTraceEvent,
): { stepName: string; starts: boolean } | null {
  if (event.type === 'map.started') {
    return { stepName: `map:${event.nodeId}`, starts: true };
  }
  if (event.type === 'map.completed') {
    return { stepName: `map:${event.nodeId}`, starts: false };
  }
  if (event.phase === 'node.started' && event.nodeId !== undefined) {
    return { stepName: `node:${event.nodeId}`, starts: true };
  }
  if (event.phase === 'node.completed' && event.nodeId !== undefined) {
    return { stepName: `node:${event.nodeId}`, starts: false };
  }
  return null;
}

function onStepEvent(
  state: MapperState,
  event: MapStepEvent | GraphTraceEvent,
  out: AgUiEvent[],
): AgUiEvent[] {
  const action = stepActionOf(event);
  if (action === null) {
    return out;
  }
  ensureStarted(state, out);
  if (action.starts) {
    if (!state.openSteps.has(action.stepName)) {
      state.openSteps.add(action.stepName);
      out.push({ type: 'STEP_STARTED', stepName: action.stepName });
    }
    return out;
  }
  if (state.openSteps.has(action.stepName)) {
    state.openSteps.delete(action.stepName);
    out.push({ type: 'STEP_FINISHED', stepName: action.stepName });
  }
  return out;
}

function onAgentOrStepEvent(state: MapperState, event: SessionEvent): AgUiEvent[] | null {
  const out: AgUiEvent[] = [];
  if (
    event.type === 'agent.spawned' ||
    event.type === 'agent.completed' ||
    event.type === 'agent.failed'
  ) {
    return onAgentEvent(state, event, out);
  }
  if (
    event.type === 'map.started' ||
    event.type === 'map.completed' ||
    event.type === 'graph.trace'
  ) {
    return onStepEvent(state, event, out);
  }
  return null;
}

function onFallbackEvent(state: MapperState, event: SessionEvent): AgUiEvent[] {
  const out: AgUiEvent[] = [];
  if (event.type === 'user' || event.type === 'model.stats' || event.type === 'memory') {
    return out;
  }
  ensureStarted(state, out);
  out.push({
    type: 'CUSTOM',
    name: `harness.${event.type.replaceAll('.', '_')}`,
    value: event,
  });
  return out;
}

export function mapSessionEvent(state: MapperState, event: SessionEvent): AgUiEvent[] {
  return (
    onLifecycleEvent(state, event) ??
    onContentEvent(state, event) ??
    onAgentOrStepEvent(state, event) ??
    onFallbackEvent(state, event)
  );
}

export function finishByStatus(
  state: MapperState,
  status: string | null | undefined,
  options: AgUiFinishOptions = {},
): AgUiEvent[] {
  const out: AgUiEvent[] = [];
  if (state.closed) {
    return out;
  }
  if (status === 'cancelled') {
    finishCancelled(state, out);
    return out;
  }
  if (status === 'failed' || status === 'dead_lettered') {
    finishError(state, out, options.message ?? 'run failed');
    return out;
  }
  if (status === 'needs_input' || status === 'waiting') {
    finishInterrupt(state, out, {
      id: options.interruptId ?? 'interrupt',
      reason: status,
      message: options.message ?? 'run is waiting for input',
    });
    return out;
  }
  if (status === 'completed' || status === null || status === undefined) {
    finishSuccess(state, out);
    return out;
  }
  finishError(state, out, `run stream ended while run was ${status}`);
  return out;
}
