import { resolveAgentTarget } from '../../application/agent-target-resolve.ts';
import { parseSpawnBudget, parseSpawnPermissions } from '../../application/graph-spawn.ts';
import { SPAWN_ITEM_LIMIT } from '../../constants.ts';
import type { AgentRosterEntry } from '../../ports/create-runtime.ts';
import { type ToolContext, type ToolDefinition, tool } from '../../ports/tools.ts';
import type { CreateAgentsToolsParams } from './create-agents-tools.ts';
import { runGuard } from './run-guard.ts';
import { scopeFor } from './scope-for.ts';

const INPUT_SHAPE_ERROR = 'input must be a string or { messages: [{ role, content }] }';
const PLACED_SPAWN_DENIED =
  'agents_spawn is unavailable in this run: background delegation needs thread-run report wiring and this run is placed on a fleet worker. Do the work inline here, or ask the user to run this agent in a thread to delegate.';
function messageShapeError(message: unknown, index: number): string | null {
  if (!message || typeof message !== 'object' || Array.isArray(message)) {
    return `input.messages[${index}] must be an object`;
  }
  const msg = message as { role?: unknown; content?: unknown };
  if (typeof msg.role !== 'string' || !msg.role) {
    return `input.messages[${index}].role must be a non-empty string`;
  }
  if (typeof msg.content !== 'string' || !msg.content.trim()) {
    return `input.messages[${index}].content must be a non-empty string`;
  }
  return null;
}
function messagesShapeError(messages: unknown[]): string | null {
  for (const [index, message] of messages.entries()) {
    const error = messageShapeError(message, index);
    if (error !== null) {
      return error;
    }
  }
  return null;
}
function childInputShapeError(value: unknown): string | null {
  if (typeof value === 'string') {
    return value.trim() === '' ? 'input must not be empty' : null;
  }
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return INPUT_SHAPE_ERROR;
  }
  const rec = value as {
    messages?: unknown;
    text?: unknown;
  };
  if (typeof rec.text === 'string') {
    return rec.text.trim() === '' ? 'input.text must not be empty' : null;
  }
  if (!Array.isArray(rec.messages) || rec.messages.length === 0) {
    return INPUT_SHAPE_ERROR;
  }
  return messagesShapeError(rec.messages);
}
function spawnCallsShapeError(calls: unknown[]): string | null {
  for (let idx = 0; idx < calls.length; idx += 1) {
    const item = calls[idx];
    const rec =
      item && typeof item === 'object'
        ? (item as {
            agentId?: unknown;
            budget?: unknown;
            input?: unknown;
            permissions?: unknown;
          })
        : null;
    const agentId = rec?.agentId;
    if (typeof agentId !== 'string' || !agentId) {
      return `calls[${idx}].agentId must be a non-empty string`;
    }
    const inputError = childInputShapeError(rec?.input);
    if (inputError !== null) {
      return `calls[${idx}].${inputError}`;
    }
    const parsed = parseSpawnBudget(rec?.budget);
    if (parsed.error !== undefined) {
      return `calls[${idx}].${parsed.error}`;
    }
    if (parsed.budget === undefined) {
      return `calls[${idx}].budget is required (maxSteps/maxTokens/deadlineMs, at least one): children never inherit and never divide the parent's budget, so every child run must be capped explicitly — an uncapped child could outlive the delegation`;
    }
    const parsedPermissions = parseSpawnPermissions(rec?.permissions);
    if (parsedPermissions.error !== undefined) {
      return `calls[${idx}].${parsedPermissions.error}`;
    }
  }
  return null;
}
function spawnCallsTargetError(calls: unknown[], roster: AgentRosterEntry[]): string | null {
  for (const item of calls) {
    const agentId = (
      item as {
        agentId: string;
      }
    ).agentId;
    const hit = resolveAgentTarget(agentId, roster);
    if ('error' in hit) {
      return hit.error;
    }
  }
  return null;
}
function spawnCallsCountError(count: number): string | null {
  if (count === 0) {
    return 'no spawn calls provided';
  }
  if (count > SPAWN_ITEM_LIMIT) {
    return `calls exceed limit ${SPAWN_ITEM_LIMIT}`;
  }
  return null;
}
async function validatedSpawnCalls(
  deps: CreateAgentsToolsParams,
  execCtx: ToolContext,
  raw: unknown,
): Promise<{ calls: unknown[] } | { error: string }> {
  if (execCtx.runControl === undefined) {
    return { error: PLACED_SPAWN_DENIED };
  }
  const rec = (raw ?? {}) as {
    calls?: unknown;
  };
  if (!Array.isArray(rec.calls)) {
    return { error: 'calls must be an array' };
  }
  const countError = spawnCallsCountError(rec.calls.length);
  if (countError !== null) {
    return { error: countError };
  }
  const shapeError = spawnCallsShapeError(rec.calls);
  if (shapeError) {
    return { error: shapeError };
  }
  const scope = scopeFor(deps, execCtx);
  const rows = await deps.agents.list(scope);
  const targetError = spawnCallsTargetError(
    rec.calls,
    rows.map((row) => ({ id: row.id, name: row.name })),
  );
  if (targetError) {
    return { error: targetError };
  }
  return { calls: rec.calls };
}
export const SPAWN_TOOL_DESCRIPTION =
  'Queue one-shot subcontracts: the graph then runs control:spawn. calls is [{ agentId, input, budget, permissions? }] — budget {maxSteps?, maxTokens?, deadlineMs?} is required per call: the child gets exactly these caps, nothing is inherited from you and nothing is split between siblings. input is required: { messages: [{ role: "user", content: "<task>" }] } or a plain string (one user message). Children always run fire-and-forget in the background: this call returns once they are started, and each child\'s settle report enters this thread as a steering message — it joins your next model step while you keep working, or wakes a new run of yours after you finish. Never call wait or sleep for a child: wait cannot observe a subagent and a parked run holds the report until the timer or signal resolves. End your turn or continue independent work instead of polling. Use agents_status only for a current snapshot (the board is cheap) and drill into one child by its spawnId: agents_status with spawnId and output: true is the only full-output collection path. The child can offer only what its own agent row grants: its packs map is the exact allowlist plus core service tools (load_tools/load_skill/Skill when its core pack is on; from a placed or fleet run load_tools is always there and load_skill/Skill only with core) and, through its own mcpServers, parent-side MCP tools — your extra pack tools are never inherited, and host run-context tools (e.g. threads_history) attach only to spawns from a main-thread run. Children never ask: `ask`-gated calls, approvals and `ask_user` are denied in child context, a child that hits an ask gate settles as failed with error.code delegated_ask naming the tool and operation, with blocked listing the call — pre-approve a delegate by passing permissions per call, e.g. {"fs.write":"allow"} (a grant may lift your own ask gate but never a gate you hold as deny; otherwise provide everything upfront). A file-path ask is not a permission gate: the path must be inside the allowed roots of the child, so share that source/folder with the child or add a file access rule — fs.read alone does not grant it. On budget exhaustion a sandboxed child gets a final toolless closing step (that step is reserved from the budget, and steps count graph nodes — maxSteps below 3 leaves the child no tool turn): its result carries the closing report in output, budget { kind, limit, used, closingStep: true } (used may exceed limit by that closing report step) and error.code budget_exceeded; if the child died before composing a report, output is null and closingStep is false — read budget and output together instead of treating the child as broken. agentId accepts an exact id, a unique id prefix (8+ chars), or a name — unknown/ambiguous targets fail here with the agent list. Prefer agents_list (reuse) before agents_create. This is not the tool name control:spawn. Delegation is unavailable in placed/fleet runs: the spawn tool errors there.';

export function spawnAgentTool(deps: CreateAgentsToolsParams): ToolDefinition {
  return tool('agents_spawn', {
    group: 'agents',
    sideEffect: 'write',
    description: SPAWN_TOOL_DESCRIPTION,
    input: {
      type: 'object',
      properties: {
        calls: {
          type: 'array',
          description: `Child runs to start fire-and-forget in the background; each settle report enters this thread as a steering message and wakes a new run — never wait or poll for it. Max ${SPAWN_ITEM_LIMIT} calls per spawn.`,
          maxItems: SPAWN_ITEM_LIMIT,
          items: {
            type: 'object',
            properties: {
              agentId: {
                type: 'string',
                description: 'Target agent id from agents_list or agents_create',
              },
              input: {
                description:
                  'Child run input (required): { "messages": [{ "role": "user", "content": "<task>" }] }, or a plain string — the engine wraps it into one user message. Other shapes are rejected.',
                oneOf: [
                  { type: 'string' },
                  {
                    type: 'object',
                    properties: {
                      messages: {
                        type: 'array',
                        description: 'Messages of the child run; the user message is the task.',
                        items: {
                          type: 'object',
                          properties: {
                            role: { type: 'string', enum: ['user'] },
                            content: { type: 'string' },
                          },
                          required: ['role', 'content'],
                          additionalProperties: false,
                        },
                      },
                    },
                    required: ['messages'],
                    additionalProperties: false,
                  },
                ],
              },
              budget: {
                type: 'object',
                description:
                  'Required child quota (maxSteps, maxTokens, deadlineMs >= 0), at least one limit. The child gets exactly these caps: nothing is inherited from you and nothing is split between children; this replaces any budget in the child agent definition. deadlineMs counts from the child start. policy is accepted and ignored: a sandboxed child never asks; on exhaustion it gets one final toolless step to write its report.',
                properties: {
                  maxSteps: {
                    type: 'number',
                    description:
                      'Node executions allowed for the child. Steps count graph nodes (the start node included) and the last allowed step is reserved as the toolless closing call: below 3 the child never gets a tool turn, 3 buys exactly one.',
                  },
                  maxTokens: { type: 'number' },
                  deadlineMs: { type: 'number' },
                  policy: {
                    type: 'string',
                    enum: ['ask', 'error'],
                    description:
                      'Accepted and ignored: a sandboxed child never asks; on budget exhaustion it gets one final toolless step to write its report.',
                  },
                },
                additionalProperties: false,
              },
              permissions: {
                type: 'object',
                description:
                  'Optional permission grants for this child run: op -> allow|ask|deny (fs.read, fs.write, process, network, mcp). A grant may lift your own ask gate for the child, but never a gate you have deny. In the sandboxed child ask behaves as deny, so grant allow for anything the child must actually do.',
              },
            },
            required: ['agentId', 'budget'],
          },
        },
      },
      required: ['calls'],
    },
    execute: async (raw, execCtx) => runGuard(() => validatedSpawnCalls(deps, execCtx, raw)),
  });
}
