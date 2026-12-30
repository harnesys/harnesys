import { createMCPClient, type MCPClient } from '@ai-sdk/mcp';
import { Experimental_StdioMCPTransport } from '@ai-sdk/mcp/mcp-stdio';
import { composeTimeoutSignal, getExternalTimeouts } from '../../application/external-timeouts.ts';
import type {
  McpCallOptions,
  McpConnection,
  McpConnector,
} from '../../application/mcp/mcp-connector.port.ts';
import { wrapHostAgentCommand } from '../../application/os-sandbox-spawn.ts';
import type { McpServerConfig, McpStdioTransport } from '../../domain/mcp.ts';
import { AiSdkMcpConnection, type AiSdkMcpTimeouts } from './ai-sdk-mcp-connection.ts';

type McpTransportLike = ReturnType<typeof buildTransport>;
interface ClosableTransport {
  close?: () => Promise<void> | void;
}

export interface AiSdkMcpConnectorTimeouts extends AiSdkMcpTimeouts {
  connectMs?: number;
}

export interface AiSdkMcpConnectorOptions {
  timeouts?: AiSdkMcpConnectorTimeouts;
  createClient?: typeof createMCPClient;
  buildTransport?: (config: McpServerConfig) => McpTransportLike;
}

export class AiSdkMcpConnector implements McpConnector {
  readonly #timeouts: AiSdkMcpConnectorTimeouts | undefined;
  readonly #createClient: typeof createMCPClient;
  readonly #buildTransport: (config: McpServerConfig) => McpTransportLike;

  constructor(options: AiSdkMcpConnectorOptions = {}) {
    this.#timeouts = options.timeouts;
    this.#createClient = options.createClient ?? createMCPClient;
    this.#buildTransport = options.buildTransport ?? buildTransport;
  }

  async connect(config: McpServerConfig, options?: McpCallOptions): Promise<McpConnection> {
    const timeoutMs =
      options?.timeoutMs ?? this.#timeouts?.connectMs ?? getExternalTimeouts().mcpConnectMs;
    const signal = composeTimeoutSignal(options?.signal, timeoutMs);
    const transport = this.#buildTransport(config);
    let settled = false;
    const clientPromise: Promise<MCPClient> = this.#createClient({
      transport,
      initializationOptions: { signal, timeout: timeoutMs },
    });
    try {
      const client = await raceConnectWithSignal(
        clientPromise,
        signal,
        `MCP connect to "${config.serverId}" timed out after ${timeoutMs}ms`,
      );
      settled = true;
      return new AiSdkMcpConnection(config.serverId, client, this.#timeouts);
    } catch (error) {
      if (!settled) {
        // Close any hung transport immediately so stdio child processes do not leak.
        await closeTransportQuietly(transport);
        void clientPromise.then(
          (lateClient) => lateClient.close().catch(() => undefined),
          () => undefined,
        );
      }
      throw error;
    }
  }
}

async function closeTransportQuietly(transport: unknown): Promise<void> {
  if (
    typeof transport === 'object' &&
    transport !== null &&
    'close' in transport &&
    typeof (transport as ClosableTransport).close === 'function'
  ) {
    try {
      await (transport as ClosableTransport).close?.();
    } catch {
      // Ignore cleanup errors on already-failed transports.
    }
  }
}

function abortErrorOf(signal: AbortSignal, fallbackMessage: string): Error {
  const reason = signal.reason;
  if (reason instanceof Error) {
    return reason;
  }
  const error = new Error(typeof reason === 'string' && reason !== '' ? reason : fallbackMessage);
  error.name = 'TimeoutError';
  return error;
}

function raceConnectWithSignal<T>(
  promise: Promise<T>,
  signal: AbortSignal,
  fallbackMessage: string,
): Promise<T> {
  if (signal.aborted) {
    return Promise.reject(abortErrorOf(signal, fallbackMessage));
  }
  return new Promise<T>((resolve, reject) => {
    const onAbort = (): void => {
      reject(abortErrorOf(signal, fallbackMessage));
    };
    signal.addEventListener('abort', onAbort, { once: true });
    promise.then(
      (value) => {
        signal.removeEventListener('abort', onAbort);
        resolve(value);
      },
      (error: unknown) => {
        signal.removeEventListener('abort', onAbort);
        reject(error);
      },
    );
  });
}

function wrapStdioArgv(transport: McpStdioTransport): { command: string; args?: string[] } {
  const wrapped = wrapHostAgentCommand({
    command: [transport.command, ...(transport.args ?? [])],
    cwd: transport.cwd ?? process.cwd(),
    env: {},
    seccomp: false,
  });
  const [command, ...args] = wrapped.argv;
  return {
    command: command ?? transport.command,
    ...(args.length > 0 || transport.args !== undefined ? { args } : {}),
  };
}

function buildTransport(config: McpServerConfig) {
  const transport = config.transport;
  if (transport.type === 'stdio') {
    const wrapped = wrapStdioArgv(transport);
    const options: {
      command: string;
      args?: string[];
      env?: Record<string, string>;
      cwd?: string;
      stderr?: 'inherit' | 'ignore' | 'pipe' | number;
    } = { command: wrapped.command, stderr: 'ignore' };
    if (wrapped.args !== undefined) {
      options.args = wrapped.args;
    }
    if (transport.env !== undefined) {
      options.env = { ...transport.env };
    }
    if (transport.cwd !== undefined) {
      options.cwd = transport.cwd;
    }
    return new Experimental_StdioMCPTransport(options);
  }
  if (transport.type === 'http') {
    const http: {
      type: 'http';
      url: string;
      headers?: Record<string, string>;
    } = {
      type: 'http',
      url: transport.url,
    };
    if (transport.headers !== undefined) {
      http.headers = { ...transport.headers };
    }
    return http;
  }
  const sse: {
    type: 'sse';
    url: string;
    headers?: Record<string, string>;
  } = {
    type: 'sse',
    url: transport.url,
  };
  if (transport.headers !== undefined) {
    sse.headers = { ...transport.headers };
  }
  return sse;
}
