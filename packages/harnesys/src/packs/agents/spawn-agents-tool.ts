import { SPAWN_ITEM_LIMIT } from '../../constants.ts';
import { type ToolContext, type ToolDefinition, tool } from '../../ports/tools.ts';
import type { CreateAgentsToolsParams } from './create-agents-tools.ts';
import { runGuard } from './run-guard.ts';
import { scopeFor } from './scope-for.ts';
import {
  parsedCalls,
  resolveSpawnCalls,
  spawnCallsCountError,
  spawnCallsShapeError,
} from './spawn-call-validation.ts';

const PLACED_SPAWN_DENIED =
  'agents_spawn is unavailable in this run: background delegation needs thread-run report wiring and this run is placed on a fleet worker. Do the work inline here, or ask the user to run this agent in a thread to delegate.';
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
  try {
    return { calls: await resolveSpawnCalls(deps, scope, calls) };
  } catch (error) {
    return { error: error instanceof Error ? error.message : String(error) };
  }
}
export const SPAWN_TOOL_DESCRIPTION =
  'Queue one-shot background subcontracts; each call starts children and returns immediately. A child\x27s settle report enters this thread as a steering message (joins your next step or wakes a new run after you finish). ' +
  'Never wait, sleep or poll for a child — the settle report wakes you; after it settles, agents_status with spawnId + output:true returns the full output if the report was truncated. ' +
  'A child gets only what its own agent row grants (its tools, core services, mcpServers); your tools are never inherited, and host run-context tools attach only to spawns from a main-thread run. ' +
  'Children cannot ask the user: a permission ask becomes an approval card in the owning thread (deny skips the call); without a live owner run it settles failed with error.code delegated_ask and blocked. ' +
  'Every call requires agentId (exact id, unique prefix 8+ chars, or name), budget (explicit caps; nothing inherited or split) and workspace ({kind:"source"|"worktree"|"folder", path, subpath?} on this run host; inherited/thread locations rejected). ' +
  'One bad call never blocks its siblings; it fails alone with its error code. Prefer agents_list before creating; delegation is unavailable in placed/fleet runs. ' +
  'Workspace paths, permissions, sourcePaths/sourceLevels and settle anatomy: load the agent-creator skill.';
export function spawnAgentTool(deps: CreateAgentsToolsParams): ToolDefinition {
  return tool('agents_spawn', {
    group: 'agents',
    sideEffect: 'write',
    guidance: ['delegation'],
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
                  'Optional agent-local mode or org preset id; unknown -> spawn_mode_missing, omit for the target default.',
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
                  'Required child quota, at least one limit; replaces any child-definition budget. On exhaustion the child gets one toolless closing-report step (budget.closingStep true; output may be null if it died first — see agent-creator §4).',
                properties: {
                  maxSteps: {
                    type: 'number',
                    description:
                      'Graph nodes executed (start node included); the last allowed step is the toolless closing report, so 3 buys one tool turn. This caps loop turns, not spend: 60 steps paired with a low maxTokens still dies early.',
                  },
                  maxTokens: {
                    type: 'number',
                    description:
                      'Total tokens across every model call (prompt + completion). Each call resends the system prompt, tool schemas and history, and cached prompt tokens still count: a tool-heavy child spends ~10-15k tokens on its first call and 30-70k per later call once tool outputs enter history. 60 steps with 320k is only ~5.3k/step and cannot finish; size by expected calls × 20-50k (or omit maxTokens and cap with maxSteps/deadlineMs).',
                  },
                  deadlineMs: { type: 'number' },
                  policy: {
                    type: 'string',
                    enum: ['ask', 'error'],
                    description: 'Accepted and ignored for sandboxed children.',
                  },
                },
                additionalProperties: false,
              },
              permissions: {
                type: 'object',
                description:
                  'Grants for this child: op -> allow|ask|deny (fs.read, fs.write, process, network, mcp); may lift your ask gate but never your deny; ask becomes an approval card in the owning thread.',
              },
              workspace: {
                description:
                  'Required child run root (not cwd): {kind:"source"|"worktree"|"folder", path, subpath?} with an absolute path on this run host; an exact source root or a path inside a source/worktree resolves to that source plus subpath, otherwise an existing folder outside protected roots. Must be readable by you and inside a container parent\x27s mounted primary/thread when isolated; no inheritance.',
                type: 'object',
                properties: {
                  kind: { enum: ['source', 'worktree', 'folder'] },
                  path: { type: 'string', minLength: 1 },
                  subpath: { type: 'string', minLength: 1 },
                },
                required: ['kind', 'path'],
                additionalProperties: false,
              },
              sourcePaths: {
                type: 'array',
                items: { type: 'string', minLength: 1 },
                description:
                  'Optional subset of your shared source roots by absolute path on this run host; unknown path SOURCE_PATH_NOT_FOUND, worktree SOURCE_PATH_IS_WORKTREE, unshared spawn_sources_denied.',
              },
              sourceLevels: {
                type: 'object',
                additionalProperties: { type: 'string', enum: ['read', 'edit'] },
                description:
                  'Optional per-source read|edit override keyed by sourcePaths absolute paths; may only lower your level (higher -> spawn_source_level_denied) and only for listed shared sources.',
              },
            },
            required: ['agentId', 'budget', 'workspace'],
          },
        },
      },
      required: ['calls'],
    },
    execute: async (raw, execCtx) => runGuard(() => validatedSpawnCalls(deps, execCtx, raw)),
  });
}
