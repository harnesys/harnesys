import {
  type EvalTurn,
  isTerminalEvalStreamEvent,
  resolveEvalCaseTurns,
} from '@harnesys/contracts';
import type { EvalStreamEvent } from '../../domain/eval/eval-events.ts';
import type { EvalRunnerStartRequest } from '../../domain/eval/eval-runner.port.ts';
import {
  type AcceptedResult,
  type AgentRunControl,
  type AgentStoppedResult,
  type LinkageChannel,
  runFailed,
} from './harness-agent-run-control.ts';

export type AgentThreadPreparedResult =
  | { kind: 'ready'; threadId: string; agentId: string }
  | { kind: 'failed'; event: EvalStreamEvent }
  | { kind: 'stopped' };

export type AgentTurnStartResult = AcceptedResult | AgentStoppedResult;

type TurnStreamOutcome = { kind: 'terminal'; event: EvalStreamEvent } | { kind: 'stopped' };

export interface AgentTurnStartInput {
  request: EvalRunnerStartRequest;
  control: AgentRunControl;
  linkage: LinkageChannel;
  threadId: string;
  agentId: string;
  text: string;
}

export interface AgentTurnStreamInput {
  request: EvalRunnerStartRequest;
  control: AgentRunControl;
  threadId: string;
  initialRunId: string;
  linkage: LinkageChannel;
  seenRunIds: Set<string>;
}

interface StreamTurnInput extends AgentTurnStreamInput {
  hooks: AgentTurnHooks;
}

export interface AgentTurnHooks {
  prepareThread(
    request: EvalRunnerStartRequest,
    control: AgentRunControl,
    linkage: LinkageChannel,
  ): Promise<AgentThreadPreparedResult>;
  startTurn(input: AgentTurnStartInput): Promise<AgentTurnStartResult>;
  streamEvents(input: AgentTurnStreamInput): AsyncIterable<EvalStreamEvent>;
  captureMemory(
    request: EvalRunnerStartRequest,
    agentId: string,
    threadId: string,
    turn: { afterTurn: number; final: boolean },
  ): Promise<readonly EvalStreamEvent[]>;
}

export function requestTurns(request: EvalRunnerStartRequest): EvalTurn[] {
  if (request.turns !== undefined && request.turns.length > 0) {
    return request.turns;
  }
  const turns = resolveEvalCaseTurns({ prompt: request.prompt });
  return turns.length > 0 ? turns : [{ role: 'user', text: request.prompt }];
}

async function* streamTurn(
  input: StreamTurnInput,
): AsyncGenerator<EvalStreamEvent, TurnStreamOutcome> {
  const { hooks, ...stream } = input;
  let terminal: EvalStreamEvent | null = null;
  const events = hooks.streamEvents(stream);
  for await (const event of events) {
    if (isTerminalEvalStreamEvent(event)) {
      terminal = event;
      continue;
    }
    yield event;
  }
  if (terminal !== null) {
    return { kind: 'terminal', event: terminal };
  }
  if (stream.control.intent !== null) {
    return { kind: 'stopped' };
  }
  return {
    kind: 'terminal',
    event: runFailed('runner_no_terminal', 'run stream ended without terminal event'),
  };
}

/**
 * Executes case turns sequentially in one thread. Intermediate run.completed
 * events are absorbed so only the final terminal event reaches the coordinator.
 */
export async function* runAgentTurns(
  hooks: AgentTurnHooks,
  request: EvalRunnerStartRequest,
  control: AgentRunControl,
  linkage: LinkageChannel,
): AsyncGenerator<EvalStreamEvent> {
  const turns = requestTurns(request);
  const prepared = await hooks.prepareThread(request, control, linkage);
  if (prepared.kind === 'failed') {
    yield prepared.event;
    return;
  }
  if (prepared.kind === 'stopped') {
    return;
  }
  const seenRunIds = new Set<string>();
  for (const [turnIndex, turn] of turns.entries()) {
    const isLastTurn = turnIndex === turns.length - 1;
    if (control.intent !== null) {
      await control.flushCancel();
      return;
    }
    const started = await hooks.startTurn({
      request,
      control,
      linkage,
      threadId: prepared.threadId,
      agentId: prepared.agentId,
      text: turn.text,
    });
    if (started.kind === 'failed') {
      yield started.event;
      return;
    }
    if (started.kind === 'stopped') {
      return;
    }
    const outcome = yield* streamTurn({
      hooks,
      request,
      control,
      threadId: prepared.threadId,
      initialRunId: started.runId,
      linkage,
      seenRunIds,
    });
    if (outcome.kind === 'stopped') {
      return;
    }
    yield* await hooks.captureMemory(request, prepared.agentId, prepared.threadId, {
      afterTurn: turnIndex + 1,
      final: isLastTurn,
    });
    if (outcome.event.type === 'run.completed' && !isLastTurn) {
      continue;
    }
    yield outcome.event;
    return;
  }
}
