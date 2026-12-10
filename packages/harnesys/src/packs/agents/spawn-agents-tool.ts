import { spawnSourcesDeniedError } from '../../application/graph-spawn.ts';
import { SPAWN_ITEM_LIMIT } from '../../constants.ts';
import { type ToolContext, type ToolDefinition, tool } from '../../ports/tools.ts';
import type { CreateAgentsToolsParams } from './create-agents-tools.ts';
import { runGuard } from './run-guard.ts';
import { scopeFor } from './scope-for.ts';
import {
  parsedCalls,
  spawnCallsCountError,
  spawnCallsShapeError,
} from './spawn-call-validation.ts';

const PLACED_SPAWN_DENIED =
  'agents_spawn is unavailable in this run: background delegation needs thread-run report wiring and this run is placed on a fleet worker. Do the work inline here, or ask the user to run this agent in a thread to delegate.';
function spawnCallsSourceError(
  calls: unknown[],
  sharedSourceIds: readonly string[],
): string | null {
  for (let idx = 0; idx < calls.length; idx += 1) {
    const rec = calls[idx] as {
      sourceIds?: unknown;
      sourceLevels?: unknown;
    };
    const error = spawnSourcesDeniedError(
      rec.sourceIds,
      rec.sourceLevels,
      sharedSourceIds,
      `calls[${idx}]`,
    );
    if (error !== null) {
      return error;
    }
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
  const parsed = parsedCalls(rec.calls);
  if ('error' in parsed) {
    return parsed;
  }
  const { calls } = parsed;
  const countError = spawnCallsCountError(calls.length);
  if (countError !== null) {
    return { error: countError };
  }
  const shapeError = spawnCallsShapeError(calls);
  if (shapeError) {
    return { error: shapeError };
  }
  const scope = scopeFor(deps, execCtx);
  const sourceError = spawnCallsSourceError(calls, scope.sourceIds);
  if (sourceError !== null) {
    return { error: sourceError };
  }
  return { calls };
}
export const SPAWN_TOOL_DESCRIPTION =
  'Queue one-shot subcontracts for background children; the graph then runs its control:spawn node (this is not the tool name control:spawn). ' +
  "Children always run fire-and-forget: the call returns once they are started and each child's settle report enters this thread as a steering message — it joins your next model step while you keep working, or wakes a new run after you finish. " +
  'Never call wait or sleep for a child: wait cannot observe a subagent and a parked sleep delays the report until the next message or timer (a signalled wait holds it entirely). End your turn or continue independent work instead of polling. ' +
  'agents_status gives a current snapshot; agents_status with spawnId and output: true is the only full-output collection path. ' +
  'A child can offer only what its own agent row grants: it can call only the tools listed in its own tools list plus its core tools (load_tools/load_skill/Skill; on a placed or fleet run load_tools is always there and load_skill/Skill only with core) and, through its own mcpServers, parent-side MCP tools. Your tools are never inherited, and host run-context tools (e.g. threads_history) attach only to spawns from a main-thread run. ' +
  'Children never ask: ask-gated calls, approvals and ask_user are denied, and a child that hits an ask gate settles as failed with error.code delegated_ask naming the tool and operation, with blocked listing the call — pre-approve what the child must do via permissions per call. ' +
  "A file-path ask is not a permission gate: the path must be inside the child's allowed roots. Narrow or widen that with sourceIds/sourceLevels, workspace, sharing the source or folder with the child, or a file access rule — fs.read alone does not grant it. " +
  'agentId accepts an exact id, a unique id prefix (8+ chars), or a name. Targets resolve at spawn time and one bad call never blocks its siblings: an unknown or ambiguous target fails that call alone with error.code spawn_target_missing plus the agent list, reported as a settled child. ' +
  'modeId picks an agent-local or org preset mode for that child run; an unknown mode fails that call with spawn_mode_missing and the child keeps the target default mode when the field is omitted. ' +
  'Prefer agents_list (reuse) before agents_create. Delegation is unavailable in placed/fleet runs: the spawn tool errors there.';
export function spawnAgentTool(deps: CreateAgentsToolsParams): ToolDefinition {
  return tool('agents_spawn', {
    group: 'agents',
    sideEffect: 'write',
    description: SPAWN_TOOL_DESCRIPTION,
    input: {
      type: 'object',
      properties: {
        calls: {
          type: ['array', 'string'],
          description: `Children to start in the background; max ${SPAWN_ITEM_LIMIT} per spawn. Pass an array, or a JSON-encoded array string if the transport stringified it.`,
          maxItems: SPAWN_ITEM_LIMIT,
          items: {
            type: 'object',
            properties: {
              agentId: {
                type: 'string',
                description: 'Target agent id from agents_list or agents_create',
              },
              modeId: {
                type: 'string',
                description:
                  'Optional mode for this child run: an agent-local mode of the target or an org preset id. Unknown modes fail this call with spawn_mode_missing; omit for the target default mode.',
              },
              input: {
                description:
                  'Required child run input; the user message is the task. Other shapes are rejected.',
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
                  'Required child quota, at least one limit: the child gets exactly these caps — nothing is inherited from you or split between siblings, and it replaces any budget in the child agent definition. deadlineMs counts from the child start. On exhaustion the child gets one final toolless step to write its report: output carries the report, budget { kind, limit, used, closingStep: true } (used may exceed limit by that step) and error.code budget_exceeded; if the child died first, output is null and closingStep is false — read budget and output together instead of treating the child as broken.',
                properties: {
                  maxSteps: {
                    type: 'number',
                    description:
                      'Steps count graph nodes (start node included); the last allowed step is reserved for the toolless closing report, so below 3 the child never gets a tool turn and 3 buys exactly one.',
                  },
                  maxTokens: { type: 'number' },
                  deadlineMs: { type: 'number' },
                  policy: {
                    type: 'string',
                    enum: ['ask', 'error'],
                    description: 'Accepted and ignored: a sandboxed child never asks.',
                  },
                },
                additionalProperties: false,
              },
              permissions: {
                type: 'object',
                description:
                  'Grants for this child: op -> allow|ask|deny (fs.read, fs.write, process, network, mcp), e.g. {"fs.write":"allow"}. A grant may lift your own ask gate for the child but never a gate you hold as deny; in the child ask behaves as deny, so grant allow for anything it must actually do.',
              },
              workspace: {
                description:
                  'Optional child run root (not just its cwd). Omit or {kind:"inherit"}: your primary directory; {kind:"thread"}: this thread\'s directory; {kind:"source", sourceId, subpath?}: a source root; {kind:"worktree", sourceId, worktreeId, subpath?}: a ready worktree; {kind:"folder", path, hostId?}: an absolute existing directory. The path must be a real directory you can read and never grant more than you have; your primary is not an implicit allow root when an override is used; a folder must be outside protected roots; container-isolated parents accept only overrides inside their mounted primary/thread directory.',
                oneOf: [
                  {
                    type: 'object',
                    properties: { kind: { const: 'inherit' } },
                    required: ['kind'],
                    additionalProperties: false,
                  },
                  {
                    type: 'object',
                    properties: { kind: { const: 'thread' } },
                    required: ['kind'],
                    additionalProperties: false,
                  },
                  {
                    type: 'object',
                    properties: {
                      kind: { const: 'source' },
                      sourceId: { type: 'string', minLength: 1 },
                      subpath: { type: 'string', minLength: 1 },
                    },
                    required: ['kind', 'sourceId'],
                    additionalProperties: false,
                  },
                  {
                    type: 'object',
                    properties: {
                      kind: { const: 'worktree' },
                      sourceId: { type: 'string', minLength: 1 },
                      worktreeId: { type: 'string', minLength: 1 },
                      subpath: { type: 'string', minLength: 1 },
                    },
                    required: ['kind', 'sourceId', 'worktreeId'],
                    additionalProperties: false,
                  },
                  {
                    type: 'object',
                    properties: {
                      kind: { const: 'folder' },
                      path: { type: 'string', minLength: 1 },
                      hostId: { type: 'string', minLength: 1 },
                    },
                    required: ['kind', 'path'],
                    additionalProperties: false,
                  },
                ],
              },
              sourceIds: {
                type: 'array',
                items: { type: 'string', minLength: 1 },
                description:
                  'Optional subset of your shared source ids for the child; by default it inherits all of them with your access levels, and its own agent record can clip these grants, never add to them. An id outside your sources fails with spawn_sources_denied; ids are never silently dropped.',
              },
              sourceLevels: {
                type: 'object',
                additionalProperties: { type: 'string', enum: ['read', 'edit'] },
                description:
                  'Optional per-source read|edit override for the child; may only lower your level (a higher one fails with spawn_source_level_denied). Keys must be shared sources and, when sourceIds is given, listed there.',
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
