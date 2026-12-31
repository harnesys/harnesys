import { createMcpTool } from '../application/mcp/create-mcp-tool.ts';
import type { McpConnection, McpConnector } from '../application/mcp/mcp-connector.port.ts';
import type { McpResourceInfo, McpServerConfig } from '../domain/mcp.ts';
import { CONSOLE_LOGGER, type Logger } from '../ports/logger.ts';
import type {
  CursorMcpJson,
  McpRegistry as McpRegistryPort,
  McpServerInfo,
  StdioEntry,
  UrlEntry,
} from '../ports/mcp.ts';
import type { ToolDefinition } from '../ports/tools.ts';
import { AiSdkMcpConnector } from './mcp/ai-sdk-mcp-connector.ts';
import {
  appendResourceTools,
  assertNoCollisions,
  createLeasedConnection,
  fingerprintOf,
  type PooledConnection,
  toServerConfig,
} from './mcp-registry.support.ts';

interface EnabledEntry {
  config: McpServerConfig;
  fingerprint: string;
  connection: McpConnection;
  tools: ToolDefinition[];
  connectedAt: number;
}
export class McpRegistry implements McpRegistryPort {
  readonly #connector: McpConnector;
  readonly #logger: Logger;
  readonly #enabled = new Map<string, EnabledEntry>();
  readonly #configs = new Map<string, McpServerConfig>();
  readonly #startFailures = new Map<string, string>();
  readonly #pool = new Map<string, PooledConnection>();
  constructor(connector?: McpConnector, logger: Logger = CONSOLE_LOGGER) {
    this.#connector = connector ?? new AiSdkMcpConnector();
    this.#logger = logger;
  }
  #ops: Promise<void> = Promise.resolve();

  #serialize<T>(work: () => Promise<T>): Promise<T> {
    const run = this.#ops.then(work, work);
    this.#ops = run.then(
      () => undefined,
      () => undefined,
    );
    return run;
  }

  loadJson(json: CursorMcpJson): Promise<void> {
    return this.#serialize(() => this.#loadJson(json));
  }

  applyServer(id: string, entry: StdioEntry | UrlEntry | null): Promise<void> {
    return this.#serialize(() => this.#applyServer(id, entry, false));
  }

  reconcile(json: CursorMcpJson, options?: { forceReload?: boolean }): Promise<void> {
    return this.#serialize(() => this.#reconcile(json, options?.forceReload === true));
  }

  enable(id: string): Promise<void> {
    return this.#serialize(() => this.#enable(id));
  }

  disable(id: string): Promise<void> {
    return this.#serialize(() => this.#disable(id));
  }

  forget(id: string): Promise<void> {
    return this.#serialize(() => this.#forget(id));
  }

  reload(id?: string): Promise<void> {
    return this.#serialize(() => this.#reload(id));
  }

  async #loadJson(json: CursorMcpJson): Promise<void> {
    for (const [id, entry] of Object.entries(json.mcpServers)) {
      if (entry.enabled === false) {
        continue;
      }
      await this.#applyServer(id, entry, false);
    }
  }

  async #applyServer(
    id: string,
    entry: StdioEntry | UrlEntry | null,
    forceReload: boolean,
  ): Promise<void> {
    if (entry === null || entry.enabled === false) {
      await this.#forget(id);
      return;
    }
    const config = toServerConfig(id, entry);
    const fingerprint = fingerprintOf(config);
    const existing = this.#enabled.get(id);
    this.#configs.set(id, config);
    if (existing !== undefined && existing.fingerprint === fingerprint && !forceReload) {
      return;
    }
    if (existing !== undefined) {
      await this.#disable(id);
    }
    await this.#enableOrSkip(id);
  }

  async #reconcile(json: CursorMcpJson, forceReload: boolean): Promise<void> {
    const desired = new Map<string, StdioEntry | UrlEntry>();
    for (const [id, entry] of Object.entries(json.mcpServers)) {
      if (entry.enabled !== false) {
        desired.set(id, entry);
      }
    }
    for (const id of [...this.#enabled.keys()]) {
      if (!desired.has(id)) {
        await this.#forget(id);
      }
    }
    for (const id of [...this.#configs.keys()]) {
      if (!desired.has(id)) {
        await this.#forget(id);
      }
    }
    for (const [id, entry] of desired) {
      await this.#applyServer(id, entry, forceReload);
    }
  }

  async #enable(id: string): Promise<void> {
    const existing = this.#enabled.get(id);
    const config = this.#configs.get(id);
    if (!config) {
      throw new Error(`MCP server config not found: ${id}`);
    }
    if (existing !== undefined && existing.fingerprint === fingerprintOf(config)) {
      return;
    }
    if (existing !== undefined) {
      await this.#disable(id);
    }
    const leased = await this.#leaseConnection(config);
    try {
      const listed = await leased.connection.listTools();
      const prefix = config.toolPrefix ?? `${config.serverId}__`;
      const tools: ToolDefinition[] = [];
      for (const raw of listed) {
        tools.push(
          createMcpTool({ serverId: config.serverId, prefix, raw, conn: leased.connection }),
        );
      }
      await appendResourceTools(tools, {
        serverId: config.serverId,
        prefix,
        conn: leased.connection,
      });
      assertNoCollisions(this.#enabled, config.serverId, tools);
      this.#enabled.set(config.serverId, {
        config,
        fingerprint: fingerprintOf(config),
        connection: leased.connection,
        tools,
        connectedAt: Date.now(),
      });
      this.#startFailures.delete(config.serverId);
    } catch (error) {
      await leased.connection.close().catch(() => undefined);
      throw error;
    }
  }

  async #leaseConnection(config: McpServerConfig): Promise<{ connection: McpConnection }> {
    const key = fingerprintOf(config);
    const pooled = this.#pool.get(key);
    if (pooled !== undefined && pooled.connection !== null) {
      pooled.refs += 1;
      return {
        connection: createLeasedConnection(this.#pool, key, pooled, pooled.connection),
      };
    }
    const connection = await this.#connector.connect(config);
    const entry: PooledConnection = { connection, refs: 1 };
    this.#pool.set(key, entry);
    return { connection: createLeasedConnection(this.#pool, key, entry, connection) };
  }

  async #disable(id: string): Promise<void> {
    const entry = this.#enabled.get(id);
    if (!entry) {
      return;
    }
    this.#enabled.delete(id);
    try {
      await entry.connection.close();
    } catch {
      return;
    }
  }

  async #forget(id: string): Promise<void> {
    this.#configs.delete(id);
    this.#startFailures.delete(id);
    await this.#disable(id);
  }

  async #reload(id?: string): Promise<void> {
    if (id) {
      await this.#disable(id);
      await this.#enableOrSkip(id);
    } else {
      const ids = [...this.#enabled.keys()];
      for (const sid of ids) {
        await this.#disable(sid);
      }
      for (const sid of [...this.#configs.keys()]) {
        await this.#enableOrSkip(sid);
      }
    }
  }

  async #enableOrSkip(id: string): Promise<void> {
    try {
      await this.#enable(id);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      this.#startFailures.set(id, message);
      this.#logger.warn(`MCP server ${id} failed to start`, message);
    }
  }

  lastStartFailures(): Record<string, string> {
    return Object.fromEntries(this.#startFailures);
  }
  failedServers(): McpServerInfo[] {
    const out: McpServerInfo[] = [];
    for (const [id, error] of this.#startFailures) {
      if (this.#enabled.has(id)) {
        continue;
      }
      const config = this.#configs.get(id);
      out.push({
        serverId: id,
        transport: config?.transport.type ?? 'stdio',
        connected: false,
        tools: [],
        resources: [],
        error,
      });
    }
    return out;
  }
  async list(): Promise<McpServerInfo[]> {
    const out: McpServerInfo[] = [];
    for (const [id, entry] of this.#enabled) {
      let resources: McpResourceInfo[] = [];
      try {
        const page = await entry.connection.listResources();
        resources = page.resources.map((r) => ({
          uri: r.uri,
          name: r.name,
          title: r.title,
          description: r.description,
          mimeType: r.mimeType,
        }));
      } catch {}
      out.push({
        serverId: id,
        transport: entry.config.transport.type,
        connected: true,
        connectedAt: entry.connectedAt,
        tools: entry.tools.map((t) => ({ name: t.name, description: t.description })),
        resources,
      });
    }
    return out;
  }
  tools(): ToolDefinition[] {
    const out: ToolDefinition[] = [];
    for (const entry of this.#enabled.values()) {
      out.push(...entry.tools);
    }
    return out;
  }
  closeAll(): Promise<void> {
    return this.#serialize(() => this.#closeAll());
  }

  async #closeAll(): Promise<void> {
    const ids = [...this.#enabled.keys()];
    for (const id of ids) {
      await this.#disable(id);
    }
    const leftovers = [...this.#pool.values()];
    this.#pool.clear();
    for (const entry of leftovers) {
      if (entry.connection !== null) {
        const connection = entry.connection;
        entry.connection = null;
        await connection.close().catch(() => undefined);
      }
    }
  }
}
