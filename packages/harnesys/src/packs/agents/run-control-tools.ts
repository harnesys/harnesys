import { AGENTS_SEND_TOOL, AGENTS_STATUS_TOOL, AGENTS_STOP_TOOL } from '../../constants.ts';
import { type PollObservation, withPollObservations } from '../../domain/poll-guard.ts';
import type { BackgroundToolStatus, RunToolControl, ToolContext } from '../../ports/tools.ts';
import { type ToolDefinition, tool } from '../../ports/tools.ts';

const RUN_CONTROL_MISSING = 'run control is unavailable in this context';
const RUN_ID_MISSING = 'run context is unavailable';

function runControlOf(ctx: ToolContext): RunToolControl | null {
  return ctx.runControl ?? null;
}

function threadIdOf(ctx: ToolContext): string | null {
  return typeof ctx.threadId === 'string' && ctx.threadId ? ctx.threadId : null;
}

function requireRunControl(
  ctx: ToolContext,
): { control: RunToolControl; threadId: string } | { error: string } {
  const control = runControlOf(ctx);
  if (!control) {
    return { error: RUN_CONTROL_MISSING };
  }
  const threadId = threadIdOf(ctx);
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

function agentsStatusTool(): ToolDefinition {
  return tool(AGENTS_STATUS_TOOL, {
    group: 'agents',
    sideEffect: 'read',
    guidance: ['delegation'],
    description:
      'One-shot diagnostic snapshot of background subagents in this thread; not a wait API and polling is rate-limited. Completion is push-based — each settled child auto-reports into this thread as a steering message that wakes a new run. ' +
      'Without spawnId: board counts {running, done, failed} plus one row per child {spawnId, name, status, idleSec?, last?, errorCode?}; never outputs or full tails. ' +
      'With spawnId: one child detail — status, activity tail, error, blocked tool calls, write-effects journal; output: true adds its full final output once settled. Running calls never return output. ' +
      'Use it for a snapshot when the user asks what a child is doing, to diagnose a stalled child, or after settle to collect full output; repeated calls for the same unchanged target within the cooldown return poll_loop_denied instead of data. Do not call it to wait for a child. ' +
      'An unknown spawnId replies with the known ids. A stalled child (check idleSec/last in the snapshot): agents_send to nudge, agents_stop to kill, agents_spawn to rerun a dead one with a summary brief.',
    input: {
      type: 'object',
      properties: {
        spawnId: {
          type: 'string',
          description: 'Drill into one child (from agents_spawn or the board); omit for the board.',
        },
        output: {
          type: 'boolean',
          description: 'With spawnId only; the board never returns outputs.',
        },
      },
      additionalProperties: false,
    },
    execute: async (raw, ctx) => {
      const guard = requireRunControl(ctx);
      if ('error' in guard) {
        return { error: guard.error };
      }
      const request = parseStatusRequest(raw);
      if ('error' in request) {
        return request;
      }
      return statusResult(await guard.control.status(guard.threadId), request);
    },
  });
}

function agentsSendTool(): ToolDefinition {
  return tool(AGENTS_SEND_TOOL, {
    group: 'agents',
    sideEffect: 'write',
    guidance: ['delegation'],
    description:
      "Send a steering message to a running background subagent. It is applied at the child's next safe point (before its next model step) — it never interrupts a tool call or model call in progress. A done/failed or settled agent cannot receive messages (rerun it via agents_spawn instead); a settled or unknown spawnId replies with the known children and their statuses. The child will report when it settles; do not poll agents_status for the effect.",
    input: {
      type: 'object',
      properties: {
        spawnId: { type: 'string', description: 'Spawn id of the running background agent.' },
        text: { type: 'string', description: 'Steering text for the child.' },
      },
      required: ['spawnId', 'text'],
      additionalProperties: false,
    },
    execute: async (raw, ctx) => {
      const guard = requireRunControl(ctx);
      if ('error' in guard) {
        return { error: guard.error };
      }
      const rec = (raw ?? {}) as { spawnId?: unknown; text?: unknown };
      if (typeof rec.spawnId !== 'string' || !rec.spawnId) {
        return { error: 'spawnId must be a non-empty string' };
      }
      if (typeof rec.text !== 'string' || !rec.text.trim()) {
        return { error: 'text must be a non-empty string' };
      }
      if (!ctx.threadId) {
        return { error: RUN_ID_MISSING };
      }
      const result = await guard.control.send(ctx.threadId, rec.spawnId, rec.text);
      if (result.ok === true) {
        ctx.pollGuard?.reset(AGENTS_STATUS_TOOL);
      }
      return result;
    },
  });
}

function agentsStopTool(): ToolDefinition {
  return tool(AGENTS_STOP_TOOL, {
    group: 'agents',
    sideEffect: 'destructive',
    guidance: ['delegation'],
    description:
      'Stop a running background subagent (a user-level Stop of the parent run aborts its running children too; a stopped child cannot be revived). Returns { ok } — the child aborts at its next engine checkpoint and closes as failed with a settle report. Do not poll agents_status for it; agents_spawn can rerun the remaining work with a summary brief once it settles. A settled or unknown spawnId replies with the known children and their statuses.',
    input: {
      type: 'object',
      properties: {
        spawnId: { type: 'string', description: 'Spawn id of the running background agent.' },
      },
      required: ['spawnId'],
      additionalProperties: false,
    },
    execute: async (raw, ctx) => {
      const guard = requireRunControl(ctx);
      if ('error' in guard) {
        return { error: guard.error };
      }
      const rec = (raw ?? {}) as { spawnId?: unknown };
      if (typeof rec.spawnId !== 'string' || !rec.spawnId) {
        return { error: 'spawnId must be a non-empty string' };
      }
      const result = await guard.control.stop(guard.threadId, rec.spawnId);
      if (result.ok === true) {
        ctx.pollGuard?.reset(AGENTS_STATUS_TOOL);
      }
      return result;
    },
  });
}

export function createAgentsRunControlTools(): ToolDefinition[] {
  return [agentsStatusTool(), agentsSendTool(), agentsStopTool()];
}
