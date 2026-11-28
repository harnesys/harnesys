import { HOOK_EVENT_NAMES } from '@harnesys/contracts';
import { resolveAgentTarget } from '../../application/agent-target-resolve.ts';
import type { AgentCatalogSummary } from '../../ports/agents-catalog.ts';
import { type ToolDefinition, tool } from '../../ports/tools.ts';
import { permissionsAskGate } from './agent-permissions.ts';
import { type AgentsUpdateInput, collectPatch } from './agent-update-collect.ts';
import { BUDGET_TUNING_TEXT, budgetJsonSchema } from './budget-json-schema.ts';
import type { CreateAgentsToolsParams } from './create-agents-tools.ts';
import { runGuard } from './run-guard.ts';
import { scopeFor } from './scope-for.ts';

export const AGENT_ID_INPUT = {
  agentId: { type: 'string', description: 'Agent id or name from agents_list' },
};

const HOOKS_INPUT = {
  type: 'array',
  description:
    'Full replacement of the stored lifecycle hooks (max 50). A hook runs its handler automatically when its event fires; the handler verdict can block a tool call, rewrite its input/output, inject context or stop the run. Handlers are permission-gated at run time: command needs permissions.process=allow, http needs network, mcp_tool needs mcp, agent needs agents (prompt needs none) — a hook whose gate is ask or deny is dropped silently.',
  maxItems: 50,
  items: {
    type: 'object',
    properties: {
      event: {
        type: 'string',
        enum: [...HOOK_EVENT_NAMES],
        description: 'Lifecycle event that fires the hook.',
      },
      matcher: {
        type: 'string',
        description:
          'Narrows the hook to the event subject: tool name (PreToolUse/PostToolUse/PostToolUseFailure/PostToolBatch/PermissionRequest/PermissionDenied), session source (SessionStart), end reason (SessionEnd), subagent type (SubagentStart/SubagentStop), compaction trigger (PreCompact/PostCompact), notification type (Notification), model name (PreModelCall/PostModelCall), node type (NodeStart/NodeEnd). Omitted, empty or "*" matches all; "a,b" or "a|b" lists exact terms; anything else is treated as a regex. Rejected for events without a subject (UserPromptSubmit, Stop).',
      },
      handler: {
        description: 'What runs when the hook fires: command, http, mcp_tool, prompt or agent.',
        oneOf: [
          {
            type: 'object',
            description:
              'Runs a local process with the hook payload as JSON on stdin; exit code and stdout are parsed as the verdict.',
            properties: {
              type: { type: 'string', enum: ['command'] },
              command: {
                type: 'string',
                description: 'Executable path (with args) or shell line; must not be empty.',
              },
              args: {
                type: 'array',
                items: { type: 'string' },
                description: 'Argument vector; then command is the executable, not a shell line.',
              },
              shell: {
                type: 'string',
                enum: ['bash', 'powershell'],
                description: 'Run through a shell; only applied when args is omitted.',
              },
              timeoutS: {
                type: 'number',
                description: 'Seconds; the built-in event default when omitted.',
              },
              async: {
                type: 'boolean',
                description:
                  'Command-only fire-and-forget: dispatched without waiting, never gates.',
              },
              env: {
                type: 'object',
                additionalProperties: { type: 'string' },
                description: 'Extra environment variables; keys match ^[A-Z_][A-Z0-9_]*$.',
              },
            },
            required: ['type', 'command'],
            additionalProperties: false,
          },
          {
            type: 'object',
            description:
              'POSTs the hook payload JSON to url; the response body must be a JSON-object verdict.',
            properties: {
              type: { type: 'string', enum: ['http'] },
              url: { type: 'string', description: 'http(s) endpoint.' },
              headers: {
                type: 'object',
                additionalProperties: { type: 'string' },
                description: 'Extra request headers.',
              },
              timeoutS: {
                type: 'number',
                description: 'Seconds; the built-in event default when omitted.',
              },
            },
            required: ['type', 'url'],
            additionalProperties: false,
          },
          {
            type: 'object',
            description:
              'Calls tool on an MCP server attached to this agent; the tool response must be a JSON-object verdict.',
            properties: {
              type: { type: 'string', enum: ['mcp_tool'] },
              server: {
                type: 'string',
                description: 'MCP server name from this agent mcpServers.',
              },
              tool: { type: 'string', description: 'Tool name on that server.' },
              input: {
                type: 'object',
                additionalProperties: { type: 'string' },
                description: `Tool arguments; each value may embed \${path} placeholders resolved from the hook payload.`,
              },
              timeoutS: {
                type: 'number',
                description: 'Seconds; the built-in event default when omitted.',
              },
            },
            required: ['type', 'server', 'tool'],
            additionalProperties: false,
          },
          {
            type: 'object',
            description:
              'One decision model call: prompt plus the hook payload ($ARGUMENTS is replaced with the payload JSON); {ok:false, reason} blocks the event, {ok:true} passes.',
            properties: {
              type: { type: 'string', enum: ['prompt'] },
              prompt: { type: 'string', description: 'Decision instruction; must not be empty.' },
              model: { type: 'string', description: 'Optional model override.' },
              timeoutS: {
                type: 'number',
                description: 'Seconds; the built-in event default when omitted.',
              },
            },
            required: ['type', 'prompt'],
            additionalProperties: false,
          },
          {
            type: 'object',
            description:
              'Runs another agent with prompt as its task ($ARGUMENTS is replaced with the payload JSON); {ok:false, reason} blocks the event, a non-JSON answer is injected as context.',
            properties: {
              type: { type: 'string', enum: ['agent'] },
              agentId: {
                type: 'string',
                description:
                  'Target agent id; required in practice (validation rejects a blank one), cannot be this agent.',
              },
              prompt: {
                type: 'string',
                description: 'Task for the target agent; must not be empty.',
              },
              model: { type: 'string', description: 'Optional model override.' },
              timeoutS: {
                type: 'number',
                description: 'Seconds; the built-in event default when omitted.',
              },
            },
            required: ['type', 'prompt'],
            additionalProperties: false,
          },
        ],
      },
      enabled: {
        type: 'boolean',
        description: 'false stores the hook without running it; defaults to true.',
      },
      timeoutS: {
        type: 'integer',
        minimum: 1,
        maximum: 600,
        description:
          'Seconds, applied when the host tests this hook; live runs use handler.timeoutS or the built-in default.',
      },
      id: {
        type: 'string',
        description:
          'Optional stable id, unique across the agent hooks; the host derives agent:event:index when omitted.',
      },
    },
    required: ['event', 'handler'],
    additionalProperties: false,
  },
};

type PatchTarget =
  | {
      row: AgentCatalogSummary;
    }
  | {
      error: string;
    };

function resolvePatchTarget(query: string, rows: AgentCatalogSummary[]): PatchTarget {
  const roster = rows.filter((row) => !row.plugin).map((row) => ({ id: row.id, name: row.name }));
  const hit = resolveAgentTarget(query, roster);
  if ('error' in hit) {
    return hit;
  }
  const row = rows.find((r) => r.id === hit.id);
  if (!row) {
    return { error: `unknown target "${query}"` };
  }
  return { row };
}

function notOwnedDelegate(name: string): { error: string } {
  return {
    error:
      `"${name}" is not your delegate; this host limits agents_update to delegates created by you ` +
      '(top-level agents are managed in the project UI).',
  };
}

async function applyUpdate(
  deps: CreateAgentsToolsParams,
  raw: unknown,
  ctx: {
    agentId?: string;
  },
): Promise<{ agentId: string } | { error: string }> {
  const patchFn = deps.agents.patch;
  if (!patchFn) {
    return { error: 'agents_update is not available in this host' };
  }
  const input = (raw ?? {}) as AgentsUpdateInput;
  if (typeof input.agentId !== 'string' || !input.agentId) {
    return { error: 'agentId must be a non-empty string' };
  }
  const scope = scopeFor(deps, ctx);
  const rows = await deps.agents.list(scope);
  const target = resolvePatchTarget(input.agentId, rows);
  if ('error' in target) {
    return target;
  }
  if (deps.ownDelegatesOnly === true && target.row.parentId !== scope.agentId) {
    return notOwnedDelegate(target.row.name);
  }
  const collected = collectPatch(input);
  if ('error' in collected) {
    return collected;
  }
  if (Object.keys(collected.patch).length === 0) {
    return { error: 'nothing to update' };
  }
  await patchFn.call(deps.agents, scope, target.row.id, collected.patch);
  return { agentId: target.row.id };
}

export function agentUpdateTool(deps: CreateAgentsToolsParams): ToolDefinition {
  return tool('agents_update', {
    group: 'agents',
    operations: ['agents'],
    sideEffect: 'write',
    description:
      (deps.ownDelegatesOnly === true
        ? 'Patch delegates created by you (this host limits agents_update to them; top-level agents are managed in the project UI): '
        : 'Patch any agent in the org (top-level and delegates; full parity with the project UI config): ') +
      'name/role/instructions, model {provider, model, effort?} (replaces the stored ref), ' +
      'runtime budget (replaces stored; omitted fields drop out), ' +
      'budgetUsdDaily, status active|archived, parentId (null promotes to top level), skills, mcpServers, ' +
      'sharedSourceIds, sourceLevels {sourceId: read|edit}, secretNames, enabledPlugins, executionProfileId, ' +
      'defaultModeId, hooks (lifecycle handlers, see the hooks schema), config, permissions (replaces the stored op → allow|ask|deny map; always asks ' +
      'the user for approval; passing permissions inside config fails with an error). ' +
      'Unknown targets, plugin agents and ambiguous names fail with an error. ' +
      'agentId accepts an exact id, a unique id prefix (8+ chars), or a name. ' +
      'At least one field besides agentId is required. Returns { agentId }.',
    input: {
      type: 'object',
      properties: {
        ...AGENT_ID_INPUT,
        name: { type: 'string', description: 'New display name' },
        role: { type: 'string', description: 'New role label (not unique)' },
        instructions: {
          type: 'string',
          description: 'New system instructions',
        },
        model: {
          type: 'object',
          description:
            'Model ref {provider, model, effort?} (replaces the stored ref; generation is a create-only field)',
          properties: {
            provider: { type: 'string' },
            model: { type: 'string' },
            effort: { type: 'string' },
          },
          required: ['provider', 'model'],
          additionalProperties: false,
        },
        budget: budgetJsonSchema({
          policyEnum: ['ask', 'error'],
          description:
            'Run budget; replaces the stored budget (omitted fields drop out). At least one of maxSteps/maxTokens/deadlineMs/policy. ' +
            BUDGET_TUNING_TEXT,
        }),
        budgetUsdDaily: { type: 'number', nullable: true },
        status: { type: 'string', enum: ['active', 'archived'] },
        parentId: { type: 'string', nullable: true },
        executionProfileId: { type: 'string', nullable: true },
        defaultModeId: { type: 'string', nullable: true },
        sharedSourceIds: { type: 'array', items: { type: 'string' } },
        sourceLevels: {
          type: 'object',
          description: 'sourceId → read|edit',
          additionalProperties: { type: 'string', enum: ['read', 'edit'] },
        },
        secretNames: { type: 'array', items: { type: 'string' } },
        skills: { type: 'array', items: { type: 'string' } },
        mcpServers: { type: 'array', items: { type: 'string' } },
        enabledPlugins: {
          type: 'object',
          description: 'plugin name → enabled',
          additionalProperties: { type: 'boolean' },
        },
        hooks: HOOKS_INPUT,
        config: { type: 'object' },
        permissions: {
          type: 'object',
          description:
            'Full replacement of the stored permission map (operation → allow|ask|deny); requires user approval; {} resets to defaults',
          additionalProperties: { type: 'string', enum: ['allow', 'ask', 'deny'] },
        },
      },
      required: ['agentId'],
    },
    gate: permissionsAskGate,
    execute: (raw, ctx) => runGuard(() => applyUpdate(deps, raw, ctx)),
  });
}
