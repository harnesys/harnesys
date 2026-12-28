import type { HarnessMcpServerConfig } from './driver.ts';
import { builtinToolPolicyFromOptions } from './mcp-tool-scopes.ts';

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function mergeOpencodeConfigContent(
  existing: string | undefined,
  mcp: Record<string, unknown>,
): string {
  let config: Record<string, unknown> = {};
  if (existing !== undefined && existing.trim().length > 0) {
    try {
      const parsed: unknown = JSON.parse(existing);
      if (isPlainRecord(parsed)) {
        config = parsed;
      }
    } catch {
      // Malformed user config content cannot be merged; keep Harnesys MCP functional.
    }
  }
  const existingMcp = isPlainRecord(config.mcp) ? config.mcp : {};
  return JSON.stringify({ ...config, mcp: { ...existingMcp, ...mcp } });
}

/**
 * OpenCode exposes MCP tools through Code Mode by default, which requires the
 * `execute` permission action. When the built-in policy denies `execute`, fall
 * back to direct MCP tools so Harnesys tools stay available without Code Mode.
 */
export function opencodeCodeModeEnabled(options: Record<string, unknown> | undefined): boolean {
  const policy = builtinToolPolicyFromOptions(options);
  if (policy.mode === 'default') {
    return true;
  }
  if (policy.mode === 'none') {
    return false;
  }
  return policy.tools.includes('execute');
}

function mcpEntryOf(
  server: HarnessMcpServerConfig,
  codemode: boolean,
): Record<string, unknown> | null {
  if (server.transport === 'http' && server.url !== undefined) {
    return {
      type: 'remote',
      url: server.url,
      ...(server.headers === undefined ? {} : { headers: server.headers }),
      oauth: false,
      ...(codemode ? {} : { codemode: false }),
    };
  }
  if (server.transport === 'stdio' && server.command !== undefined) {
    return {
      type: 'local',
      command: [server.command, ...(server.args ?? [])],
      ...(server.env === undefined ? {} : { environment: server.env }),
      ...(codemode ? {} : { codemode: false }),
    };
  }
  return null;
}

export function opencodeMcpConfig(
  servers: readonly HarnessMcpServerConfig[],
  options: Record<string, unknown> | undefined,
): Record<string, unknown> {
  const codemode = opencodeCodeModeEnabled(options);
  const mcp: Record<string, unknown> = {};
  for (const server of servers) {
    const entry = mcpEntryOf(server, codemode);
    if (entry !== null) {
      mcp[server.name] = entry;
    }
  }
  return mcp;
}
