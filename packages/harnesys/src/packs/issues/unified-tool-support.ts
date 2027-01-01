import type { JsonSchema } from '../../domain/json-schema.ts';
import type { ToolDefinition } from '../../ports/tools.ts';

export function mustTool(tools: readonly ToolDefinition[], name: string): ToolDefinition {
  const found = tools.find((entry) => entry.name === name);
  if (found === undefined) {
    throw new Error(`unified issue tool requires ${name}`);
  }
  return found;
}

export function propertiesOf(
  tools: readonly ToolDefinition[],
  name: string,
): Record<string, JsonSchema> {
  return (mustTool(tools, name).input.properties ?? {}) as Record<string, JsonSchema>;
}

export function requiredFields(tools: readonly ToolDefinition[], name: string): string[] {
  const required = mustTool(tools, name).input.required;
  return Array.isArray(required)
    ? required.filter((key): key is string => typeof key === 'string' && key !== 'action')
    : [];
}

export function mergedProperties(
  tools: readonly ToolDefinition[],
  names: readonly string[],
  exclude: readonly string[] = [],
): Record<string, JsonSchema> {
  const skipped = new Set(['action', ...exclude]);
  const properties: Record<string, JsonSchema> = {};
  for (const name of names) {
    for (const [key, schema] of Object.entries(propertiesOf(tools, name))) {
      if (skipped.has(key) || properties[key] !== undefined) {
        continue;
      }
      properties[key] = schema;
    }
  }
  return properties;
}

export function stripDescriptions(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map(stripDescriptions);
  }
  if (value !== null && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [key, entry] of Object.entries(value as Record<string, unknown>)) {
      if (key !== 'description') {
        out[key] = stripDescriptions(entry);
      }
    }
    return out;
  }
  return value;
}

export function rejectUnsupportedFields(
  toolName: string,
  action: string,
  input: Record<string, unknown>,
  fields: readonly string[],
): void {
  const allowed = new Set(fields);
  const rejected = Object.keys(input).filter((key) => key !== 'action' && !allowed.has(key));
  if (rejected.length > 0) {
    throw new Error(
      `${toolName} action "${action}" does not accept ${rejected.join(', ')}; valid fields for "${action}": ${['action', ...fields].join(', ')}`,
    );
  }
}

export function requireFields(
  toolName: string,
  action: string,
  input: Record<string, unknown>,
  required: readonly string[],
): void {
  const missing = required.filter((key) => {
    const value = input[key];
    return value === undefined || value === null || value === '';
  });
  if (missing.length > 0) {
    throw new Error(`${toolName} action "${action}" requires ${missing.join(', ')}`);
  }
}

export function assertKnownAction<T extends string>(
  action: unknown,
  actions: readonly T[],
): asserts action is T {
  if (typeof action !== 'string' || !(actions as readonly string[]).includes(action)) {
    throw new Error(
      `unknown action: ${JSON.stringify(action)}; valid actions: ${actions.join(', ')}`,
    );
  }
}

export function fieldsWithoutAction(input: Record<string, unknown>): Record<string, unknown> {
  const { action: _action, ...fields } = input;
  return fields;
}
