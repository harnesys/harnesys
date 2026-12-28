import { MCP_APP_MIME_TYPE, MCP_APPS_EXTENSION_ID } from './mcp-apps.schema.ts';

export interface McpAppsExtensionSettings {
  mimeTypes: readonly string[];
}

export interface McpAppsClientCapability {
  readonly extensions: {
    readonly 'io.modelcontextprotocol/ui': {
      readonly mimeTypes: readonly [typeof MCP_APP_MIME_TYPE];
    };
  };
}

/**
 * Capabilities fragment passed to MCP `initialize` for hosts that can render
 * MCP Apps. Matches `mcpAppClientCapabilities` from `@ai-sdk/mcp`.
 */
export function mcpAppsClientCapability(): McpAppsClientCapability {
  return {
    extensions: {
      'io.modelcontextprotocol/ui': {
        mimeTypes: [MCP_APP_MIME_TYPE],
      },
    },
  };
}

function settingsFrom(record: unknown): McpAppsExtensionSettings | null {
  if (typeof record !== 'object' || record === null) {
    return null;
  }
  const settings = (record as Record<string, unknown>)[MCP_APPS_EXTENSION_ID];
  if (typeof settings !== 'object' || settings === null) {
    return null;
  }
  const mimeTypes = (settings as { mimeTypes?: unknown }).mimeTypes;
  if (!Array.isArray(mimeTypes) || !mimeTypes.every((item) => typeof item === 'string')) {
    return null;
  }
  return { mimeTypes };
}

/**
 * Reads MCP Apps settings from client capabilities. The canonical location is
 * `capabilities.extensions["io.modelcontextprotocol/ui"]`; older hosts that put
 * the same extension object under `capabilities._meta` are also recognized.
 */
export function mcpAppsExtensionSettings(capabilities: unknown): McpAppsExtensionSettings | null {
  if (typeof capabilities !== 'object' || capabilities === null) {
    return null;
  }
  const record = capabilities as { extensions?: unknown; _meta?: unknown };
  return settingsFrom(record.extensions) ?? settingsFrom(record._meta);
}

export function clientSupportsMcpApps(capabilities: unknown): boolean {
  return mcpAppsExtensionSettings(capabilities)?.mimeTypes.includes(MCP_APP_MIME_TYPE) === true;
}

/**
 * Adds the MCP Apps extension advertisement to a client capabilities object
 * without dropping unrelated extensions.
 */
export function withMcpAppsCapability(
  capabilities: Record<string, unknown> = {},
): Record<string, unknown> {
  const existing = capabilities.extensions;
  const extensions =
    typeof existing === 'object' && existing !== null && !Array.isArray(existing)
      ? { ...(existing as Record<string, unknown>) }
      : {};
  const current = extensions[MCP_APPS_EXTENSION_ID];
  const currentMimeTypes =
    typeof current === 'object' &&
    current !== null &&
    Array.isArray((current as { mimeTypes?: unknown }).mimeTypes)
      ? ((current as { mimeTypes: unknown[] }).mimeTypes.filter(
          (item): item is string => typeof item === 'string',
        ) as string[])
      : [];
  const mimeTypes = currentMimeTypes.includes(MCP_APP_MIME_TYPE)
    ? currentMimeTypes
    : [...currentMimeTypes, MCP_APP_MIME_TYPE];
  extensions[MCP_APPS_EXTENSION_ID] = { ...(isRecord(current) ? current : {}), mimeTypes };
  return { ...capabilities, extensions };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
