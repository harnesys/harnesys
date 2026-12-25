/** Name of the flat schema property that selects an action-merged tool operation. */
export const TOOL_ACTION_FIELD = 'action';

/** Prefix for tool policy map keys: `tool:<toolName>` and `tool:<toolName>:<action>`. */
export const TOOL_PERMISSION_PREFIX = 'tool:';
/** Alias kept for callers that only care about the per-action key namespace. */
export const TOOL_ACTION_PERMISSION_PREFIX = TOOL_PERMISSION_PREFIX;

export interface ParsedToolPolicyKey {
  kind: 'tool' | 'action';
  tool: string;
  action?: string;
}

/** Tool-level policy key for any tool: `tool:<toolName>`. */
export function toolPermissionKey(toolName: string): string {
  return `${TOOL_PERMISSION_PREFIX}${toolName}`;
}

export function parseToolPolicyKey(key: string): ParsedToolPolicyKey | undefined {
  if (!key.startsWith(TOOL_PERMISSION_PREFIX)) {
    return undefined;
  }
  const rest = key.slice(TOOL_PERMISSION_PREFIX.length);
  if (rest.length === 0) {
    return undefined;
  }
  const separator = rest.lastIndexOf(':');
  if (separator === -1) {
    return { kind: 'tool', tool: rest };
  }
  if (separator === 0 || separator === rest.length - 1) {
    return undefined;
  }
  return { kind: 'action', tool: rest.slice(0, separator), action: rest.slice(separator + 1) };
}

export function isToolPolicyKey(key: string): boolean {
  return parseToolPolicyKey(key) !== undefined;
}

export function parseToolActionPermissionKey(
  key: string,
): { tool: string; action: string } | undefined {
  const parsed = parseToolPolicyKey(key);
  if (parsed?.kind !== 'action' || parsed.action === undefined) {
    return undefined;
  }
  return { tool: parsed.tool, action: parsed.action };
}

export function isToolActionPermissionKey(key: string): boolean {
  return parseToolActionPermissionKey(key) !== undefined;
}

function actionSchemaOf(schema: unknown): Record<string, unknown> | undefined {
  if (!schema || typeof schema !== 'object' || Array.isArray(schema)) {
    return undefined;
  }
  const properties = (schema as { properties?: unknown }).properties;
  if (!properties || typeof properties !== 'object' || Array.isArray(properties)) {
    return undefined;
  }
  const actionSchema = (properties as Record<string, unknown>)[TOOL_ACTION_FIELD];
  if (!actionSchema || typeof actionSchema !== 'object' || Array.isArray(actionSchema)) {
    return undefined;
  }
  return actionSchema as Record<string, unknown>;
}

/**
 * Action names declared by a flat `properties.action.enum` schema, in schema order.
 * Tools without a string action enum have no static per-action surface.
 */
export function toolActionNames(schema: unknown): string[] {
  const actionSchema = actionSchemaOf(schema);
  if (actionSchema === undefined) {
    return [];
  }
  const values = actionSchema.enum;
  if (!Array.isArray(values)) {
    return [];
  }
  return values.filter((value): value is string => typeof value === 'string' && value.length > 0);
}

/**
 * True when the tool declares a flat free-form `properties.action` string (no enum), so action
 * names come from runtime input (add-on kinds, host/MCP tools) instead of schema metadata.
 */
export function toolActionSchemaIsDynamic(schema: unknown): boolean {
  const actionSchema = actionSchemaOf(schema);
  if (actionSchema === undefined || actionSchema.enum !== undefined) {
    return false;
  }
  const type = actionSchema.type;
  return type === 'string' || (Array.isArray(type) && type.includes('string'));
}

/**
 * The validated action value selected by a tool call. Static enum schemas accept only declared
 * values; dynamic free-form action schemas accept any non-empty string.
 */
export function toolActionOf(schema: unknown, input: unknown): string | undefined {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    return undefined;
  }
  const action = (input as Record<string, unknown>)[TOOL_ACTION_FIELD];
  if (typeof action !== 'string' || action.length === 0) {
    return undefined;
  }
  const names = toolActionNames(schema);
  if (names.length > 0) {
    return names.includes(action) ? action : undefined;
  }
  return toolActionSchemaIsDynamic(schema) ? action : undefined;
}

export function toolActionPermissionKey(toolName: string, action: string): string {
  return `${TOOL_ACTION_PERMISSION_PREFIX}${toolName}:${action}`;
}
