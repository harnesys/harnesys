import { HOOK_EVENT_NAMES } from '@harnesys/contracts';

export const HOOKS_INPUT = {
  type: 'array',
  description:
    'Full replacement of the stored lifecycle hooks (max 50). A handler can block, rewrite input/output, inject context or stop the run; handlers are permission-gated (command=process, http=network, mcp_tool=mcp, agent=agents, prompt=none) and an ask/deny gate drops the hook silently. Handler types: command {command, args?, shell?, timeoutS?, async?, env?}, http {url, headers?, timeoutS?}, mcp_tool {server, tool, input?, timeoutS?}, prompt {prompt, model?, timeoutS?}, agent {agentId?, prompt, model?, timeoutS?}. Full field table and matcher rules: agent-creator skill §11. Invalid hooks are rejected server-side with the exact field.',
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
    "Lifecycle hooks that run on the created agent's runs (agents_update replaces them in full; validated server-side; see the hooks reference in the agent-creator skill)",
};

export const HOOKS_SUBAGENT_CREATE_INPUT = {
  ...HOOKS_INPUT,
  description:
    "Lifecycle hooks that run on the delegate's runs; a delegate is one-shot, so its events fire per spawn (agents_update replaces them in full; validated server-side; see the hooks reference in the agent-creator skill)",
};
