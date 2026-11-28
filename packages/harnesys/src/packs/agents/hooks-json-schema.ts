import { HOOK_EVENT_NAMES } from '@harnesys/contracts';

export const HOOKS_INPUT = {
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
                description:
                  'Executable path (with args); must not be empty. A full shell line requires shell to be set to bash or powershell.',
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

export const HOOKS_CREATE_INPUT = {
  ...HOOKS_INPUT,
  description:
    "Lifecycle hooks that run on the created agent's runs (agents_update replaces them in full; validated server-side; see the hooks reference in the agent-creator skill)",
};

export const HOOKS_SUBAGENT_CREATE_INPUT = {
  ...HOOKS_INPUT,
  description:
    "Lifecycle hooks that run on the delegate's runs; a delegate is one-shot, so its events fire per spawn (agents_update replaces them in full; validated server-side; see the hooks reference in the agent-creator skill)",
};
