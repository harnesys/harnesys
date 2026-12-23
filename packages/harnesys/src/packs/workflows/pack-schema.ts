import { z } from 'zod';
import type { JsonSchema } from '../../domain/json-schema.ts';

const SCHEMA_ID_BASE = 'urn:harnesys:contracts:workflows';

/**
 * Zod's JSON Schema output is wider than the pack's `JsonSchema` (boolean
 * subschemas, `$defs` references, `format: "uuid"` annotations). Every schema
 * is generated from the `@harnesys/contracts` workflow schemas; `$id` keeps
 * `#/$defs/...` refs resolving against this schema. Zod emits `format: "uuid"`
 * alongside its regex pattern; the tool validator's Ajv has no formats plugin
 * and logs unknown-format warnings, so drop the redundant format annotation.
 */
function stripFormats(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map(stripFormats);
  }
  if (typeof value !== 'object' || value === null) {
    return value;
  }
  const out: Record<string, unknown> = {};
  for (const [key, entry] of Object.entries(value)) {
    if (key === 'format' && typeof entry === 'string') {
      continue;
    }
    out[key] = stripFormats(entry);
  }
  return out;
}

export function packSchema(schema: z.ZodType, id: string, description?: string): JsonSchema {
  const json = stripFormats(z.toJSONSchema(schema, { io: 'input' })) as JsonSchema;
  return {
    ...json,
    $id: `${SCHEMA_ID_BASE}:${id}`,
    ...(description === undefined ? {} : { description }),
  };
}

export const UUID = z.string().uuid();
