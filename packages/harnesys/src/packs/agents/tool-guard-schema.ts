import type { JsonSchema } from '../../domain/json-schema.ts';
import { MAX_TOOL_GUARD_RULES, TOOL_GUARD_DECISIONS } from '../../domain/tool-guard.ts';

export const TOOL_GUARD_RULES_SCHEMA: JsonSchema = {
  type: 'array',
  maxItems: MAX_TOOL_GUARD_RULES,
  description:
    'Declarative guard rules evaluated top to bottom before the tool gate and permissions. First matching rule wins per call path; `allow` lifts only guard denials, `deny` blocks with a clear error. `tool` is a tool name or glob (edit_file, edit_*, *); `path` is a glob relative to the agent cwd or absolute; omit `path` to match the tool itself.',
  items: {
    type: 'object',
    properties: {
      id: {
        type: 'string',
        minLength: 1,
        description: 'Stable id used in denial messages and diagnostics (unique in the list)',
      },
      tool: {
        type: 'string',
        minLength: 1,
        description: 'Tool name or glob: exact name, edit_*, *',
      },
      path: {
        type: 'string',
        minLength: 1,
        description:
          'Path glob relative to the agent cwd (or absolute), e.g. **/*.spec.ts or deploy/**',
      },
      decision: { type: 'string', enum: [...TOOL_GUARD_DECISIONS] },
      reason: { type: 'string', description: 'Human-readable reason shown with the denial' },
    },
    required: ['tool', 'decision'],
    additionalProperties: false,
  },
};
