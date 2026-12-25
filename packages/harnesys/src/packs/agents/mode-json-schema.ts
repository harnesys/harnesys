import type { JsonSchema } from '../../domain/json-schema.ts';

/** JSON Schema for one agent-local mode definition accepted by agent_change_set changes.modes. */
export function modeJsonSchema(): JsonSchema {
  return {
    type: 'object',
    properties: {
      id: { type: 'string' },
      name: { type: 'string' },
      description: { type: 'string' },
      instructions: { type: 'string' },
      skills: { type: 'array', items: { type: 'string' }, maxItems: 32 },
      tools: { type: 'array', items: { type: 'string' }, maxItems: 128 },
      permissions: {
        type: 'object',
        description: 'Mode permission gates: op → allow|ask|deny',
        additionalProperties: { type: 'string', enum: ['allow', 'ask', 'deny'] },
      },
      exposure: {
        type: 'object',
        additionalProperties: { type: 'string', enum: ['direct', 'deferred'] },
      },
      exposureDefault: { type: 'string', enum: ['direct', 'deferred'] },
    },
    required: ['id', 'name'],
    additionalProperties: false,
  };
}
