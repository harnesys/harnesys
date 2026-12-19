import { AGENTS_SEND_TOOL, AGENTS_STATUS_TOOL, AGENTS_STOP_TOOL } from '../../constants.ts';
import type { BackgroundToolStatus, RunToolControl, ToolContext } from '../../ports/tools.ts';
import { type ToolDefinition, tool } from '../../ports/tools.ts';

const RUN_CONTROL_MISSING = 'run control is unavailable in this context';
const RUN_ID_MISSING = 'run context is unavailable';
const STILL_RUNNING_NOTE = 'still running — end your turn; the settle report wakes you';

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

function boardSignature(agents: BackgroundToolStatus[]): string {
  return agents
    .map((agent) => `${agent.spawnId}:${agent.status}`)
    .sort()
    .join('|');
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

async function unknownSpawnError(
  control: RunToolControl,
  threadId: string,
  spawnId: string,
): Promise<Record<string, unknown>> {
  const known = await control.status(threadId);
  const list = knownBackgroundAgentsText(known);
  return {
    error: list
      ? `no background agent with spawnId "${spawnId}" in this thread; known: ${list}`
      : 'no background agents in this thread yet',
  };
}

interface RunControlObservation {
  // spawns already shown as a running snapshot in this run/thread
  detailObserved: Set<string>;
  // last board snapshot signature per run/thread, for unchanged-running suppression
  boardSignatures: Map<string, string>;
}

function scopeKey(ctx: ToolContext, threadId: string): string {
  return `${ctx.runId ?? ''}\u0000${threadId}`;
}

function detailKey(ctx: ToolContext, threadId: string, spawnId: string): string {
  return `${scopeKey(ctx, threadId)}\u0000${spawnId}`;
}

function createObservation(): RunControlObservation {
  return { detailObserved: new Set(), boardSignatures: new Map() };
}

function resetObservation(
  observation: RunControlObservation,
  ctx: ToolContext,
  threadId: string,
  spawnId: string,
): void {
  observation.detailObserved.delete(detailKey(ctx, threadId, spawnId));
  observation.boardSignatures.delete(scopeKey(ctx, threadId));
}

function boardResultOf(
  observation: RunControlObservation,
  ctx: ToolContext,
  threadId: string,
  agents: BackgroundToolStatus[],
): Record<string, unknown> {
  const signature = boardSignature(agents);
  const key = scopeKey(ctx, threadId);
  const running = agents.some((agent) => agent.status === 'running');
  const repeated = running && observation.boardSignatures.get(key) === signature;
  observation.boardSignatures.set(key, signature);
  if (!repeated) {
    return boardPayload(agents);
  }
  return {
    counts: boardCounts(agents),
    allSettled: false,
    note: STILL_RUNNING_NOTE,
  };
}

interface ChildResultInput {
  observation: RunControlObservation;
  ctx: ToolContext;
  threadId: string;
  spawnId: string;
  agent: BackgroundToolStatus;
  withOutput: boolean;
}

function childResultOf(input: ChildResultInput): Record<string, unknown> {
  const { observation, ctx, threadId, spawnId, agent, withOutput } = input;
  const key = detailKey(ctx, threadId, spawnId);
  if (agent.status === 'running') {
    if (observation.detailObserved.has(key)) {
      return {
        spawnId: agent.spawnId,
        status: 'running',
        note: STILL_RUNNING_NOTE,
      };
    }
    observation.detailObserved.add(key);
    return childDetailOf(agent, false);
  }
  observation.detailObserved.delete(key);
  return childDetailOf(agent, withOutput);
}

function agentsStatusTool(observation: RunControlObservation): ToolDefinition {
  return tool(AGENTS_STATUS_TOOL, {
    group: 'agents',
    sideEffect: 'read',
    guidance: ['delegation'],
    description:
      'Snapshot of background subagents started in this thread; completion is push-based — each settled child auto-reports into this thread as a steering message that wakes a new run, so do not poll for it. ' +
      'Without spawnId: counts {running, done, failed} plus a row per child {spawnId, name, status, idleSec?, last?, errorCode?}; never outputs or full tails. A repeated board call while the same children are still running returns counts only with a still-running note. ' +
      'With spawnId: the first call while a child is running returns its detail — status, full activity tail, error, blocked tool calls, write-effects journal; repeated calls while it is still running return only a still-running note and no tail/output/board data (even with output: true). Once settled (or after agents_send/agents_stop), status returns detail again, and output: true adds the full final output — the only full-output collection path; running calls never return output. An unknown spawnId replies with the known ids. ' +
      'A stalled child (check idleSec/last in the first snapshot): agents_send to nudge, agents_stop to kill, agents_spawn to rerun a dead one with a summary brief.',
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
      const rec = (raw ?? {}) as { spawnId?: unknown; output?: unknown };
      const spawnId = typeof rec.spawnId === 'string' && rec.spawnId ? rec.spawnId : undefined;
      if (spawnId === undefined && rec.output === true) {
        return { error: 'output requires spawnId; the board never returns outputs' };
      }
      const agents = await guard.control.status(guard.threadId, spawnId);
      if (spawnId === undefined) {
        return boardResultOf(observation, ctx, guard.threadId, agents);
      }
      const agent = agents[0];
      if (agent === undefined) {
        observation.detailObserved.delete(detailKey(ctx, guard.threadId, spawnId));
        return unknownSpawnError(guard.control, guard.threadId, spawnId);
      }
      return childResultOf({
        observation,
        ctx,
        threadId: guard.threadId,
        spawnId,
        agent,
        withOutput: rec.output === true,
      });
    },
  });
}

function agentsSendTool(observation: RunControlObservation): ToolDefinition {
  return tool(AGENTS_SEND_TOOL, {
    group: 'agents',
    sideEffect: 'write',
    guidance: ['delegation'],
    description:
      "Send a steering message to a running background subagent. It is applied at the child's next safe point (before its next model step) — it never interrupts a tool call or model call in progress. A done/failed or settled agent cannot receive messages (rerun it via agents_spawn instead); a settled or unknown spawnId replies with the known children and their statuses. A successful send refreshes agents_status detail for this child.",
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
        resetObservation(observation, ctx, guard.threadId, rec.spawnId);
      }
      return result;
    },
  });
}

function agentsStopTool(observation: RunControlObservation): ToolDefinition {
  return tool(AGENTS_STOP_TOOL, {
    group: 'agents',
    sideEffect: 'destructive',
    guidance: ['delegation'],
    description:
      'Stop a running background subagent (a user-level Stop of the parent run aborts its running children too; a stopped child cannot be revived). Returns { ok } — the child aborts at its next engine checkpoint and closes as failed. The next agents_status with its spawnId returns a fresh snapshot of the tail and write-effects journal, then agents_spawn can rerun the remaining work with a summary brief. A settled or unknown spawnId replies with the known children and their statuses.',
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
        resetObservation(observation, ctx, guard.threadId, rec.spawnId);
      }
      return result;
    },
  });
}

export function createAgentsRunControlTools(): ToolDefinition[] {
  const observation = createObservation();
  return [agentsStatusTool(observation), agentsSendTool(observation), agentsStopTool(observation)];
}
