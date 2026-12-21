import type { JsonSchema } from '../../domain/json-schema.ts';

/** JSON Schema for one agent-local mode definition accepted by agent_change_set changes.modes. */
export function modeJsonSchema(): JsonSchema {
  return {
    type: 'object',
    description:
      'Agent-local mode definition; id and name are required. Omitted optional fields stay unset.',
    properties: {
      id: {
        type: 'string',
        minLength: 1,
        maxLength: 48,
        pattern: '^[a-z0-9][a-z0-9_-]*$',
        description:
          'Mode id: lowercase letters, digits, dash or underscore; "default" is reserved',
      },
      name: { type: 'string', minLength: 1, maxLength: 80 },
      description: { type: 'string', maxLength: 200 },
      instructions: { type: 'string', maxLength: 6000 },
      skills: { type: 'array', items: { type: 'string' }, maxItems: 32 },
      tools: {
        type: 'array',
        items: { type: 'string' },
        maxItems: 128,
        description:
          'Exact tool names this mode may use (strict subset of the agent tools); [] means no project tools, omitted keeps every agent tool',
      },
      permissions: {
        type: 'object',
        additionalProperties: { type: 'string', enum: ['allow', 'ask', 'deny'] },
        description: 'Mode permission gates: op → allow|ask|deny',
      },
      exposure: {
        type: 'object',
        additionalProperties: { type: 'string', enum: ['direct', 'deferred'] },
        description: 'Per-tool direct|deferred overrides for this mode',
      },
      exposureDefault: { type: 'string', enum: ['direct', 'deferred'] },
    },
    required: ['id', 'name'],
    additionalProperties: false,
  };
}
