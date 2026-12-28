import { createMcpResourceTools } from '../application/mcp/create-mcp-resource-tools.ts';
import type { McpConnection } from '../application/mcp/mcp-connector.port.ts';
import type { McpServerConfig } from '../domain/mcp.ts';
import type { StdioEntry, UrlEntry } from '../ports/mcp.ts';
import type { ToolDefinition } from '../ports/tools.ts';

export interface PooledConnection {
  connection: McpConnection | null;
  refs: number;
}
interface EnabledLike {
  config: McpServerConfig;
  tools: ToolDefinition[];
}
export function createLeasedConnection(
  pool: Map<string, PooledConnection>,
  key: string,
  pooled: PooledConnection,
  underlying: McpConnection,
): McpConnection {
  let closed = false;
  return {
    serverId: underlying.serverId,
    listTools: (options) => underlying.listTools(options),
    callTool: (name, input, options) => underlying.callTool(name, input, options),
    listResources: (cursor, options) => underlying.listResources(cursor, options),
    readResource: (uri, options) => underlying.readResource(uri, options),
    close: async () => {
      if (closed) {
        return;
      }
      closed = true;
      pooled.refs -= 1;
      if (pooled.refs > 0) {
        return;
      }
      if (pooled.connection !== null) {
        const current = pooled.connection;
        pooled.connection = null;
        if (pool.get(key) === pooled) {
          pool.delete(key);
        }
        await current.close().catch(() => undefined);
      }
    },
  };
}
export function fingerprintOf(config: McpServerConfig): string {
  return JSON.stringify({
    serverId: config.serverId,
    transport: config.transport,
    toolPrefix: config.toolPrefix,
    allowTools: config.allowTools,
  });
}
export function toServerConfig(id: string, entry: StdioEntry | UrlEntry): McpServerConfig {
  if ('command' in entry) {
    return {
      serverId: id,
      toolPrefix: entry.toolPrefix,
      transport: {
        type: 'stdio',
        command: entry.command,
        args: entry.args,
        env: entry.env,
        cwd: entry.cwd,
      },
    };
  }
  return {
    serverId: id,
    toolPrefix: entry.toolPrefix,
    transport: {
      type: (entry.type ?? 'http') as 'sse' | 'http',
      url: entry.url,
      headers: entry.headers,
    },
  };
}
export function assertNoCollisions(
  enabled: Map<string, EnabledLike>,
  serverId: string,
  tools: ToolDefinition[],
): void {
  const claimed = new Map<string, string>();
  for (const entry of enabled.values()) {
    for (const item of entry.tools) {
      claimed.set(item.name, entry.config.serverId);
    }
  }
  for (const item of tools) {
    const owner = claimed.get(item.name);
    if (owner !== undefined) {
      throw new Error(`MCP tool name collision: ${item.name} (servers ${owner} and ${serverId})`);
    }
  }
}
export function appendResourceTools(
  tools: ToolDefinition[],
  params: {
    serverId: string;
    prefix: string;
    conn: McpConnection;
  },
): void {
  const claimed = new Set(tools.map((item) => item.name));
  try {
    for (const item of createMcpResourceTools(params)) {
      if (claimed.has(item.name)) {
        continue;
      }
      claimed.add(item.name);
      tools.push(item);
    }
  } catch {}
}
