import { AGENTS_RUN_TOOL } from '../../constants.ts';
import { type PollObservation, withPollObservations } from '../../domain/poll-guard.ts';
import type {
  BackgroundToolStatus,
  RunToolControl,
  SideEffect,
  ToolContext,
} from '../../ports/tools.ts';
import { type ToolDefinition, tool } from '../../ports/tools.ts';

export const AGENTS_RUN_ACTIONS = ['status', 'send', 'stop'] as const;
export type AgentsRunAction = (typeof AGENTS_RUN_ACTIONS)[number];

interface AgentsRunInput {
  action?: unknown;
  spawnId?: unknown;
  output?: unknown;
  text?: unknown;
}

const RUN_CONTROL_MISSING = 'run control is unavailable in this context';
const RUN_ID_MISSING = 'run context is unavailable';

function hasRunAction(value: unknown): value is AgentsRunAction {
  return typeof value === 'string' && (AGENTS_RUN_ACTIONS as readonly unknown[]).includes(value);
}

function sideEffectForRunAction(action: unknown): SideEffect {
  if (action === 'stop') {
    return 'destructive';
  }
  return action === 'send' ? 'write' : 'read';
}

function invalidRunActionError(action: unknown): string {
  const shown = JSON.stringify(action) ?? String(action);
  return `unknown action: ${shown}; valid actions: ${AGENTS_RUN_ACTIONS.join(', ')}. Use action "status" for the background subagent board or one child detail (with spawnId, output: true for its settled final output), "send" with spawnId and text to steer a running child, or "stop" with spawnId to stop a running child.`;
}

interface RunControlGuard {
  control: RunToolControl;
  threadId: string;
}

function requireRunControl(ctx: ToolContext): RunControlGuard | { error: string } {
  const control = ctx.runControl ?? null;
  if (!control) {
    return { error: RUN_CONTROL_MISSING };
  }
  const threadId = typeof ctx.threadId === 'string' && ctx.threadId ? ctx.threadId : null;
  if (!threadId) {
    return { error: RUN_ID_MISSING };
  }
  return { control, threadId };
}

const BOARD_ACTIVITY_CHARS = 100;

function idleSecOf(agent: BackgroundToolStatus): number | undefined {
  return agent.idleMs === undefined ? undefined : Math.round(agent.idleMs / 1000);
}

function boardRowOf(agent: BackgroundToolStatus): Record<string, unknown> {
  const idleSec = idleSecOf(agent);
  const last =
    agent.status === 'running' && agent.tail ? agent.tail.slice(-BOARD_ACTIVITY_CHARS) : undefined;
  const writes =
    agent.status === 'failed' && agent.effects !== undefined
      ? agent.effects.entries.length + agent.effects.omitted
      : undefined;
  return {
    spawnId: agent.spawnId,
    name: agent.agentName ?? agent.agentId,
    status: agent.status,
    ...(idleSec !== undefined ? { idleSec } : {}),
    ...(last !== undefined ? { last } : {}),
    ...(agent.error !== undefined ? { errorCode: agent.error.code } : {}),
    ...(writes !== undefined ? { writes } : {}),
  };
}

function boardCounts(agents: BackgroundToolStatus[]): Record<string, number> {
  const counts: Record<string, number> = { running: 0, done: 0, failed: 0 };
  for (const agent of agents) {
    const value = counts[agent.status] ?? 0;
    counts[agent.status] = value + 1;
  }
  return counts;
}

function boardPayload(agents: BackgroundToolStatus[]): Record<string, unknown> {
  const counts = boardCounts(agents);
  return {
    counts,
    allSettled: counts.running === 0,
    agents: agents.map(boardRowOf),
  };
}

function childDetailOf(agent: BackgroundToolStatus, withOutput: boolean): Record<string, unknown> {
  const idleSec = idleSecOf(agent);
  return {
    spawnId: agent.spawnId,
    name: agent.agentName ?? agent.agentId,
    agentId: agent.agentId,
    status: agent.status,
    ...(idleSec !== undefined ? { idleSec } : {}),
    ...(agent.tail !== undefined ? { tail: agent.tail } : {}),
    ...(agent.error !== undefined ? { error: agent.error } : {}),
    ...(agent.blocked !== undefined ? { blocked: agent.blocked } : {}),
    ...(agent.budget !== undefined ? { budget: agent.budget } : {}),
    ...(agent.quota !== undefined ? { quota: agent.quota } : {}),
    ...(agent.usage !== undefined ? { usage: agent.usage } : {}),
    ...(agent.effects !== undefined ? { effects: agent.effects } : {}),
    ...(agent.caps !== undefined ? { caps: agent.caps } : {}),
    ...(agent.toolUse !== undefined ? { toolUse: agent.toolUse } : {}),
    ...(withOutput && agent.output !== undefined ? { output: agent.output } : {}),
  };
}

export function knownBackgroundAgentsText(
  agents: Array<{ spawnId: string; agentId: string; agentName?: string; status: string }>,
): string {
  return agents.map((a) => `${a.spawnId} (${a.agentName ?? a.agentId}): ${a.status}`).join(', ');
}

function unknownSpawnError(
  agents: BackgroundToolStatus[],
  spawnId: string,
): Record<string, unknown> {
  const list = knownBackgroundAgentsText(agents);
  return {
    error: list
      ? `no background agent with spawnId "${spawnId}" in this thread; known: ${list}`
      : 'no background agents in this thread yet',
  };
}

function statusStateOf(agent: BackgroundToolStatus): string {
  return `${agent.status}:${agent.error?.code ?? ''}`;
}

function boardStateOf(agents: BackgroundToolStatus[]): string {
  return agents
    .map((agent) => `${agent.spawnId}:${statusStateOf(agent)}`)
    .sort()
    .join('|');
}

function statusPollObservations(
  agents: BackgroundToolStatus[],
  spawnId: string | undefined,
): PollObservation[] {
  const running = agents.filter((agent) => agent.status === 'running');
  if (running.length === 0) {
    return [];
  }
  const boardState = boardStateOf(agents);
  const observations: PollObservation[] = [];
  if (spawnId === undefined) {
    observations.push({
      target: 'board',
      state: boardState,
      message:
        'poll_loop_denied: board state was already checked and nothing changed. Do not poll background agents — continue independent work or end your turn; each settle report wakes you.',
    });
    for (const agent of running) {
      observations.push({
        target: agent.spawnId,
        state: statusStateOf(agent),
        message: childPollMessage(agent.spawnId),
      });
    }
    return observations;
  }
  const child = agents.find((agent) => agent.spawnId === spawnId);
  if (child?.status !== 'running') {
    return [];
  }
  observations.push({
    target: child.spawnId,
    state: statusStateOf(child),
    message: childPollMessage(child.spawnId),
  });
  return observations;
}

function childPollMessage(spawnId: string): string {
  return `poll_loop_denied: spawn ${spawnId} is still running and was already checked. Do not poll it — continue independent work or end your turn; its settle report wakes you.`;
}

function parseStatusRequest(
  raw: unknown,
): { spawnId?: string; output: boolean } | { error: string } {
  const rec = (raw ?? {}) as { spawnId?: unknown; output?: unknown };
  const spawnId = typeof rec.spawnId === 'string' && rec.spawnId ? rec.spawnId : undefined;
  if (spawnId === undefined && rec.output === true) {
    return { error: 'output requires spawnId; the board never returns outputs' };
  }
  return {
    ...(spawnId === undefined ? {} : { spawnId }),
    output: rec.output === true,
  };
}

function statusResult(
  agents: BackgroundToolStatus[],
  request: { spawnId?: string; output: boolean },
): Record<string, unknown> {
  const { spawnId } = request;
  if (spawnId === undefined) {
    return withPollObservations(boardPayload(agents), statusPollObservations(agents, undefined));
  }
  const agent = agents.find((row) => row.spawnId === spawnId);
  if (agent === undefined) {
    return unknownSpawnError(agents, spawnId);
  }
  const observations = statusPollObservations(agents, spawnId);
  const detail = childDetailOf(agent, request.output && agent.status !== 'running');
  return observations.length > 0 ? withPollObservations(detail, observations) : detail;
}

async function executeStatusAction(
  guard: RunControlGuard,
  raw: unknown,
): Promise<Record<string, unknown>> {
  const request = parseStatusRequest(raw);
  if ('error' in request) {
    return request;
  }
  return statusResult(await guard.control.status(guard.threadId), request);
}

function validSpawnId(input: AgentsRunInput): string | { error: string } {
  if (typeof input.spawnId !== 'string' || !input.spawnId) {
    return { error: 'spawnId must be a non-empty string' };
  }
  return input.spawnId;
}

async function executeSendAction(
  ctx: ToolContext,
  guard: RunControlGuard,
  input: AgentsRunInput,
): Promise<unknown> {
  const spawnId = validSpawnId(input);
  if (typeof spawnId !== 'string') {
    return spawnId;
  }
  if (typeof input.text !== 'string' || !input.text.trim()) {
    return { error: 'text must be a non-empty string' };
  }
  if (!ctx.threadId) {
    return { error: RUN_ID_MISSING };
  }
  const result = await guard.control.send(ctx.threadId, spawnId, input.text);
  if (result.ok === true) {
    ctx.pollGuard?.reset(AGENTS_RUN_TOOL);
  }
  return result;
}

async function executeStopAction(
  ctx: ToolContext,
  guard: RunControlGuard,
  input: AgentsRunInput,
): Promise<unknown> {
  const spawnId = validSpawnId(input);
  if (typeof spawnId !== 'string') {
    return spawnId;
  }
  const result = await guard.control.stop(guard.threadId, spawnId);
  if (result.ok === true) {
    ctx.pollGuard?.reset(AGENTS_RUN_TOOL);
  }
  return result;
}

function agentsRunTool(): ToolDefinition {
  return tool(AGENTS_RUN_TOOL, {
    group: 'agents',
    sideEffect: 'destructive',
    sideEffectFor: (input) => sideEffectForRunAction((input as AgentsRunInput | undefined)?.action),
    guidance: ['delegation'],
    description:
      'Control in-thread background subagents by action (action "status" = read; "send" and "stop" = write). ' +
      'These are children keyed by spawnId inside this thread (graph control:spawn, map workers, legacy in-thread spawn). ' +
      'Children started with agents_spawn live in their own threads and never appear here — use agents_spawn history/send/retry/stop with threadId for those. ' +
      'action "status": one-shot diagnostic snapshot of in-thread background children; not a wait API and polling is rate-limited. Completion is push-based — each settled child auto-reports into this thread as a steering message that wakes a new run. ' +
      'Without spawnId: board counts {running, done, failed} plus one row per child {spawnId, name, status, idleSec?, last?, errorCode?}; never outputs or full tails. ' +
      'With spawnId: one child detail — status, activity tail, error, blocked tool calls, write-effects journal; output: true adds its full final output once settled. Running calls never return output. ' +
      'Use it for a snapshot when the user asks what an in-thread background child is doing, to diagnose a stalled one, or after settle to collect full output; repeated calls for the same unchanged target within the cooldown return poll_loop_denied instead of data. Do not call it to wait for a child. ' +
      'An unknown spawnId replies with the known ids. A stalled child (check idleSec/last in the snapshot): action "send" to nudge, action "stop" to kill; after it settles, start remaining work with a fresh agents_spawn brief if needed. ' +
      'action "send": send a steering message to a running in-thread background child (requires spawnId and text). It is applied at the child\x27s next safe point (before its next model step) — it never interrupts a tool call or model call in progress. A done/failed or settled agent cannot receive messages; a settled or unknown spawnId replies with the known children and their statuses. The child will report when it settles; do not poll agents_run action "status" for the effect. ' +
      'action "stop": stop a running in-thread background child (requires spawnId; a user-level Stop of the parent run aborts its running children too; a stopped child cannot be revived). Returns { ok } — the child aborts at its next engine checkpoint and closes as failed with a settle report. Do not poll agents_run action "status" for it.',
    input: {
      type: 'object',
      properties: {
        action: {
          type: 'string',
          enum: [...AGENTS_RUN_ACTIONS],
          description:
            'status = read the in-thread background board or one child detail (read); send = steer a running child with text (write); stop = stop a running child (write).',
        },
        spawnId: {
          type: 'string',
          description:
            'status: drill into one in-thread background child from the board (spawnId), omit for the board. send/stop: spawn id of the running in-thread background agent. Not a threadId from agents_spawn.',
        },
        output: {
          type: 'boolean',
          description: 'status with spawnId only; the board never returns outputs.',
        },
        text: { type: 'string', description: 'send: steering text for the child.' },
      },
      required: ['action'],
      additionalProperties: false,
    },
    execute: async (raw, ctx) => {
      const input = (raw ?? {}) as AgentsRunInput;
      const action = input.action;
      if (!hasRunAction(action)) {
        return { error: invalidRunActionError(action) };
      }
      const guard = requireRunControl(ctx);
      if ('error' in guard) {
        return { error: guard.error };
      }
      if (action === 'status') {
        return await executeStatusAction(guard, raw);
      }
      if (action === 'send') {
        return await executeSendAction(ctx, guard, input);
      }
      return await executeStopAction(ctx, guard, input);
    },
  });
}

export function createAgentsRunControlTools(): ToolDefinition[] {
  return [agentsRunTool()];
}
