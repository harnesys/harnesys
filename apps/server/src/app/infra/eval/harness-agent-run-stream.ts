import { isTerminalEvalStreamEvent } from '@harnesys/contracts';
import type { StreamRunEventsUseCase } from '../../application/threads/stream-run-events.use-case.ts';
import type { EvalStreamEvent } from '../../domain/eval/eval-events.ts';
import type { EvalRunnerStartRequest } from '../../domain/eval/eval-runner.port.ts';
import type {
  LocalExecutorPort,
  ThreadWorkState,
} from '../../domain/thread/local-executor.port.ts';
import { AgentSessionEventMapper } from './harness-agent-event-mapper.ts';
import type { AgentRunControl, LinkageChannel } from './harness-agent-run-control.ts';
import { messageOf, runFailed } from './harness-agent-run-control.ts';

const BACKGROUND_POLL_MS = 50;

type RunStreamOutcome = { kind: 'terminal'; event: EvalStreamEvent } | { kind: 'no_terminal' };

type NextThreadWork = { kind: 'runs'; runIds: string[] } | { kind: 'idle' } | { kind: 'stopped' };

type NextWorkAction = 'runs' | 'idle' | 'stop';

export interface AgentRunStreamArgs {
  request: EvalRunnerStartRequest;
  control: AgentRunControl;
  threadId: string;
  initialRunId: string;
  linkage: LinkageChannel;
  streamRunEvents: StreamRunEventsUseCase;
  executor: LocalExecutorPort;
  /**
   * Shared set of thread run ids already consumed by this trial. Multi-turn
   * trials reuse one thread, so later turns must not rediscover earlier turns'
   * top-level user runs.
   */
  seenRunIds?: Set<string>;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function hasPendingWork(state: ThreadWorkState): boolean {
  return (
    state.runningSubagents > 0 ||
    state.runningBackgroundJobs > 0 ||
    state.queuedMessages > 0 ||
    state.pendingReports > 0
  );
}

function applyNextWork(next: NextThreadWork, queue: string[], seen: Set<string>): NextWorkAction {
  if (next.kind === 'stopped') {
    return 'stop';
  }
  if (next.kind === 'idle') {
    return 'idle';
  }
  for (const runId of next.runIds) {
    seen.add(runId);
    queue.push(runId);
  }
  return 'runs';
}

function startFollowUpRun(
  runId: string,
  initialRunId: string,
  control: AgentRunControl,
  threadId: string,
  linkage: LinkageChannel,
): boolean {
  if (runId === initialRunId) {
    return true;
  }
  control.beginRun(runId);
  linkage.push({ threadId, threadRunId: runId });
  return control.intent === null;
}

async function* consumeSingleRun(
  args: AgentRunStreamArgs,
  runId: string,
  mapper: AgentSessionEventMapper,
): AsyncGenerator<EvalStreamEvent, RunStreamOutcome> {
  const { request, control, threadId, streamRunEvents } = args;
  let terminal: EvalStreamEvent | null = null;
  try {
    const stream = await streamRunEvents.execute({
      orgId: request.orgId,
      threadId,
      runId,
      fromSeq: 0,
      principal: request.principal,
    });
    for await (const sessionEvent of stream) {
      for (const event of mapper.map(sessionEvent)) {
        if (isTerminalEvalStreamEvent(event)) {
          terminal = event;
          break;
        }
        yield event;
      }
      if (terminal !== null) {
        break;
      }
    }
  } catch (error) {
    return { kind: 'terminal', event: runFailed('agent_failed', messageOf(error)) };
  }
  if (terminal === null) {
    if (control.intent !== null) {
      return { kind: 'no_terminal' };
    }
    return {
      kind: 'terminal',
      event: runFailed('runner_no_terminal', 'run stream ended without terminal event'),
    };
  }
  return { kind: 'terminal', event: terminal };
}

async function discoverTopLevelRuns(
  executor: LocalExecutorPort,
  orgId: string,
  threadId: string,
  seen: ReadonlySet<string>,
): Promise<string[]> {
  const store = await executor.events(orgId);
  const events = await store.listByThread(threadId);
  const runIds: string[] = [];
  for (const event of events) {
    if (event.type !== 'user') {
      continue;
    }
    const runId = event.runId;
    if (typeof runId !== 'string' || runId.length === 0) {
      continue;
    }
    if (seen.has(runId) || runIds.includes(runId)) {
      continue;
    }
    runIds.push(runId);
  }
  return runIds;
}

async function waitForNextWork(
  executor: LocalExecutorPort,
  orgId: string,
  control: AgentRunControl,
  threadId: string,
  seen: ReadonlySet<string>,
): Promise<NextThreadWork> {
  for (;;) {
    if (control.intent !== null) {
      return { kind: 'stopped' };
    }
    const state = await executor.threadWorkState(orgId, threadId);
    if (state.activeRunId !== null) {
      if (!seen.has(state.activeRunId)) {
        return { kind: 'runs', runIds: [state.activeRunId] };
      }
      await sleep(BACKGROUND_POLL_MS);
      continue;
    }
    if (hasPendingWork(state)) {
      await sleep(BACKGROUND_POLL_MS);
      continue;
    }
    const missed = await discoverTopLevelRuns(executor, orgId, threadId, seen);
    if (missed.length > 0) {
      return { kind: 'runs', runIds: missed };
    }
    return { kind: 'idle' };
  }
}

interface StreamState {
  seen: Set<string>;
  queue: string[];
  lastCompleted: EvalStreamEvent | null;
}

type NextRunStep =
  | { kind: 'stop' }
  | { kind: 'idle'; event: EvalStreamEvent | null }
  | { kind: 'run'; runId: string };

async function resolveNextRun(args: AgentRunStreamArgs, state: StreamState): Promise<NextRunStep> {
  if (args.control.intent !== null) {
    return { kind: 'stop' };
  }
  let runId = state.queue.shift();
  if (runId === undefined) {
    const next = await waitForNextWork(
      args.executor,
      args.request.orgId,
      args.control,
      args.threadId,
      state.seen,
    );
    const action = applyNextWork(next, state.queue, state.seen);
    if (action === 'stop') {
      return { kind: 'stop' };
    }
    if (action === 'idle') {
      return { kind: 'idle', event: state.lastCompleted };
    }
    runId = state.queue.shift();
  }
  return runId === undefined ? { kind: 'stop' } : { kind: 'run', runId };
}

export async function* streamAgentRunEvents(
  args: AgentRunStreamArgs,
): AsyncGenerator<EvalStreamEvent> {
  const seen = args.seenRunIds ?? new Set<string>();
  seen.add(args.initialRunId);
  const state: StreamState = {
    seen,
    queue: [args.initialRunId],
    lastCompleted: null,
  };
  for (;;) {
    const step = await resolveNextRun(args, state);
    if (step.kind === 'stop') {
      return;
    }
    if (step.kind === 'idle') {
      if (step.event !== null) {
        args.control.markTerminal();
        yield step.event;
      }
      return;
    }
    if (
      !startFollowUpRun(step.runId, args.initialRunId, args.control, args.threadId, args.linkage)
    ) {
      return;
    }
    const outcome = yield* consumeSingleRun(args, step.runId, new AgentSessionEventMapper());
    if (outcome.kind === 'no_terminal') {
      return;
    }
    if (outcome.event.type !== 'run.completed') {
      args.control.markTerminal();
      yield outcome.event;
      return;
    }
    // A completed run is not the end of the trial while background subagents
    // or exit-reporting jobs still run: their report wakes a follow-up run in
    // this thread that belongs to the same trial.
    state.lastCompleted = outcome.event;
  }
}
