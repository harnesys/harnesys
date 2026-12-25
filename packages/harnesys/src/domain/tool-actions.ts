/** Name of the flat schema property that selects an action-merged tool operation. */
export const TOOL_ACTION_FIELD = 'action';

/** Prefix for per-action permission map keys: `tool:<toolName>:<action>`. */
export const TOOL_ACTION_PERMISSION_PREFIX = 'tool:';

export function parseToolActionPermissionKey(
  key: string,
): { tool: string; action: string } | undefined {
  if (!key.startsWith(TOOL_ACTION_PERMISSION_PREFIX)) {
    return undefined;
  }
  const rest = key.slice(TOOL_ACTION_PERMISSION_PREFIX.length);
  const separator = rest.lastIndexOf(':');
  if (separator <= 0 || separator === rest.length - 1) {
    return undefined;
  }
  return { tool: rest.slice(0, separator), action: rest.slice(separator + 1) };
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
