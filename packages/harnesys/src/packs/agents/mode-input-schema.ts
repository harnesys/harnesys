import type { JsonSchema } from '../../domain/json-schema.ts';
import type { ToolExposure } from '../../ports/tools.ts';

export type ModeGate = 'allow' | 'ask' | 'deny';

export interface ModePatch {
  id?: string;
  name?: string;
  description?: string | null;
  instructions?: string | null;
  skills?: string[] | null;
  tools?: string[] | null;
  permissions?: Record<string, ModeGate> | null;
  exposure?: Record<string, ToolExposure> | null;
  exposureDefault?: ToolExposure | null;
}

export const MODE_PROPERTIES: Record<string, JsonSchema> = {
  description: { type: 'string', maxLength: 200 },
  instructions: { type: 'string', maxLength: 6000 },
  skills: { type: 'array', items: { type: 'string' }, maxItems: 32 },
  tools: {
    type: ['array', 'null'],
    items: { type: 'string' },
    maxItems: 128,
    description:
      'Exact tool names this mode may use (strict subset of the agent tools); [] means no project tools, null/omitted keeps every agent tool. Core service and core pack tools stay.',
  },
  permissions: {
    type: ['object', 'null'],
    propertyNames: { pattern: '^tool:[^:]+(?::.+)?$' },
    additionalProperties: { enum: ['allow', 'ask', 'deny'] },
    description:
      'Mode permission gates: tool:<toolName> and tool:<toolName>:<action> keys → allow|ask|deny. Replaces the map.',
  },
  exposure: {
    type: ['object', 'null'],
    additionalProperties: { type: 'string', enum: ['direct', 'deferred'] },
    description:
      'Per-tool direct|deferred overrides for this mode. Null clears the map; omitted keeps the current map on update.',
  },
  exposureDefault: {
    type: ['string', 'null'],
    enum: ['direct', 'deferred', null],
    description:
      'Default exposure for tools in this mode: direct or deferred. Null clears it; omitted keeps the current value on update.',
  },
};

export const PRESET_MODE_PROPERTIES: Record<string, JsonSchema> = {
  description: { type: 'string', maxLength: 200 },
  instructions: { type: 'string', maxLength: 6000 },
  skills: { type: 'array', items: { type: 'string' }, maxItems: 32 },
  tools: {
    type: ['array', 'null'],
    items: { type: 'string' },
    maxItems: 128,
    description:
      'Exact tool names this mode may use (strict subset of the agent tools); [] means no project tools, null/omitted keeps every agent tool.',
  },
  permissions: {
    type: ['object', 'null'],
    propertyNames: { pattern: '^tool:[^:]+(?::.+)?$' },
    additionalProperties: { enum: ['allow', 'ask', 'deny'] },
    description:
      'Mode permission gates: tool:<toolName> and tool:<toolName>:<action> keys → allow|ask|deny. Replaces the map.',
  },
  exposure: {
    type: 'object',
    additionalProperties: { type: 'string', enum: ['direct', 'deferred'] },
    description: 'Per-tool direct|deferred overrides for this mode preset.',
  },
};
