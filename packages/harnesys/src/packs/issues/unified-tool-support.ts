import type { JsonSchema } from '../../domain/json-schema.ts';
import { type SideEffect, type ToolContext, type ToolDefinition, tool } from '../../ports/tools.ts';
import { runGuard } from './run-guard.ts';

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

export function fieldNames(tools: readonly ToolDefinition[], name: string): string[] {
  return Object.keys(propertiesOf(tools, name)).filter((key) => key !== 'action');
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

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function stripPropertyMap(properties: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [name, schema] of Object.entries(properties)) {
    out[name] = stripDescriptions(schema);
  }
  return out;
}

export function stripDescriptions(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map(stripDescriptions);
  }
  if (!isRecord(value)) {
    return value;
  }
  const out: Record<string, unknown> = {};
  for (const [key, entry] of Object.entries(value)) {
    if (key === 'description') {
      continue;
    }
    out[key] =
      key === 'properties' && isRecord(entry) ? stripPropertyMap(entry) : stripDescriptions(entry);
  }
  return out;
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

export interface DelegatedActionToolSpec {
  name: string;
  description: string;
  input: JsonSchema;
  actions: readonly string[];
  fields: Record<string, readonly string[]>;
  required: Record<string, readonly string[]>;
  sideEffect: SideEffect;
  sideEffectFor: (action: unknown, input: Record<string, unknown>) => SideEffect;
  delegate: (
    action: string,
    fields: Record<string, unknown>,
  ) => { toolName: string; input: Record<string, unknown> };
}

export function createDelegatedActionTool(
  tools: readonly ToolDefinition[],
  spec: DelegatedActionToolSpec,
): ToolDefinition {
  const actions = spec.actions;
  const fields = spec.fields;
  const required = spec.required;
  return tool(spec.name, {
    group: 'issues',
    sideEffect: spec.sideEffect,
    sideEffectFor: (input) => {
      const record = (input ?? {}) as Record<string, unknown>;
      return spec.sideEffectFor(record.action, record);
    },
    description: spec.description,
    input: stripDescriptions(spec.input) as JsonSchema,
    execute: (raw: unknown, ctx: ToolContext) =>
      runGuard(async () => {
        const input = (raw ?? {}) as Record<string, unknown>;
        assertKnownAction(input.action, actions);
        const action = input.action;
        rejectUnsupportedFields(spec.name, action, input, fields[action] ?? []);
        requireFields(spec.name, action, input, required[action] ?? []);
        const call = spec.delegate(action, fieldsWithoutAction(input));
        return await mustTool(tools, call.toolName).execute(call.input, ctx);
      }),
  });
}
