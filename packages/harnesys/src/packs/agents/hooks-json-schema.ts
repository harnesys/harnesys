import { HOOK_EVENT_NAMES } from '@harnesys/contracts';

export const MAX_STOP_ATTEMPTS_INPUT = {
  type: 'integer',
  minimum: 0,
  description:
    'Maximum Stop/SubagentStop hook block retries per run (per spawn for SubagentStop); 0 finishes immediately with hook.stop_exhausted, omitted defaults to 3.',
};

export const HOOKS_INPUT = {
  type: 'array',
  description:
    'Full replacement of the stored lifecycle hooks (max 50). A handler can block, rewrite input/output, inject context or stop the run; on Stop/SubagentStop a block returns control to the model with the reason (up to maxStopAttempts times, payload includes stop_attempt) while stop terminates immediately and wins over block. Handlers are permission-gated (command=tool:shell, http=tool:fetch, mcp_tool=tool:mcp, agent=tool:agents_spawn, prompt=none) and an ask/deny gate drops the hook silently. Handler types: command {command, args?, shell?, timeoutS?, async?, env?}, http {url, headers?, timeoutS?}, mcp_tool {server, tool, input?, timeoutS?}, prompt {prompt, model?, timeoutS?}, agent {agentId?, prompt, model?, timeoutS?}. Full field table and matcher rules: agent-creator skill §11. Invalid hooks are rejected server-side with the exact field.',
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
          'Narrows the hook to the event subject; omitted, empty or "*" matches all. Events without a subject reject it. Details: agent-creator §11.',
      },
      handler: {
        type: 'object',
        description:
          'command, http, mcp_tool, prompt or agent. Fields per type are listed in the hooks input description and agent-creator §11.',
        properties: {
          type: {
            type: 'string',
            enum: ['command', 'http', 'mcp_tool', 'prompt', 'agent'],
          },
        },
        required: ['type'],
        additionalProperties: true,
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
          'Hook-level timeout in seconds; live runs use handler.timeoutS or the event default.',
      },
      id: {
        type: 'string',
        description: 'Optional stable id, unique across the agent hooks.',
      },
    },
    required: ['event', 'handler'],
    additionalProperties: false,
  },
};

export const HOOKS_CREATE_INPUT = {
  ...HOOKS_INPUT,
  description:
    'Lifecycle hooks that run on the created agent\'s runs; action "subagent" is a one-shot delegate, so its events fire per spawn (agents_manage action "update" replaces them in full; validated server-side; see the hooks reference in the agent-creator skill)',
};
