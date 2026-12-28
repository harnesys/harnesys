import type { MCPClient } from '@ai-sdk/mcp';
import { composeTimeoutSignal, getExternalTimeouts } from '../../application/external-timeouts.ts';
import type {
  ListResourcesPage,
  McpCallOptions,
  McpConnection,
  RawResourceContent,
  RawResourceDescriptor,
  RawResourceReadResult,
  RawToolDescriptor,
} from '../../application/mcp/mcp-connector.port.ts';

export interface AiSdkMcpTimeouts {
  listToolsMs?: number;
  callToolMs?: number;
  resourceMs?: number;
}

export class AiSdkMcpConnection implements McpConnection {
  readonly serverId: string;
  readonly #client: MCPClient;
  readonly #timeouts: AiSdkMcpTimeouts | undefined;

  constructor(serverId: string, client: MCPClient, timeouts?: AiSdkMcpTimeouts) {
    this.serverId = serverId;
    this.#client = client;
    this.#timeouts = timeouts;
  }

  async listTools(options?: McpCallOptions): Promise<RawToolDescriptor[]> {
    const timeoutMs =
      options?.timeoutMs ?? this.#timeouts?.listToolsMs ?? getExternalTimeouts().mcpListToolsMs;
    const signal = composeTimeoutSignal(options?.signal, timeoutMs);
    const listed = await raceWithSignal(
      this.#client.listTools({ options: { signal, timeout: timeoutMs } }),
      signal,
      `MCP listTools on "${this.serverId}" timed out after ${timeoutMs}ms`,
    );
    const out: RawToolDescriptor[] = [];
    for (const item of listed.tools) {
      const description = typeof item.description === 'string' ? item.description : '';
      const outputSchema = (item as { outputSchema?: unknown }).outputSchema;
      out.push({
        name: item.name,
        description,
        inputSchema: toInputSchema(item.inputSchema),
        ...(isRecord(outputSchema) ? { outputSchema } : {}),
      });
    }
    return out;
  }

  callTool(name: string, input: unknown, options?: McpCallOptions): Promise<unknown> {
    const timeoutMs =
      options?.timeoutMs ?? this.#timeouts?.callToolMs ?? getExternalTimeouts().mcpCallToolMs;
    const signal = composeTimeoutSignal(options?.signal, timeoutMs);
    return raceWithSignal(
      this.#client.callTool({
        name,
        arguments: toCallArguments(input),
        options: { signal, timeout: timeoutMs },
      }),
      signal,
      `MCP callTool "${name}" on "${this.serverId}" timed out after ${timeoutMs}ms`,
    );
  }

  async listResources(cursor?: string, options?: McpCallOptions): Promise<ListResourcesPage> {
    const timeoutMs =
      options?.timeoutMs ?? this.#timeouts?.resourceMs ?? getExternalTimeouts().mcpResourceMs;
    const signal = composeTimeoutSignal(options?.signal, timeoutMs);
    const listed = await raceWithSignal(
      this.#client.listResources({
        ...(cursor === undefined ? {} : { params: { cursor } }),
        options: { signal, timeout: timeoutMs },
      }),
      signal,
      `MCP listResources on "${this.serverId}" timed out after ${timeoutMs}ms`,
    );
    const resources: RawResourceDescriptor[] = [];
    for (const item of listed.resources) {
      const resource: RawResourceDescriptor = {
        uri: item.uri,
        name: item.name,
      };
      if (item.title !== undefined) {
        resource.title = item.title;
      }
      if (item.description !== undefined) {
        resource.description = item.description;
      }
      if (item.mimeType !== undefined) {
        resource.mimeType = item.mimeType;
      }
      if (item.size !== undefined) {
        resource.size = item.size;
      }
      resources.push(resource);
    }
    const page: ListResourcesPage = { resources };
    if (listed.nextCursor !== undefined) {
      page.nextCursor = listed.nextCursor;
    }
    return page;
  }

  async readResource(uri: string, options?: McpCallOptions): Promise<RawResourceReadResult> {
    const timeoutMs =
      options?.timeoutMs ?? this.#timeouts?.resourceMs ?? getExternalTimeouts().mcpResourceMs;
    const signal = composeTimeoutSignal(options?.signal, timeoutMs);
    const read = await raceWithSignal(
      this.#client.readResource({ uri, options: { signal, timeout: timeoutMs } }),
      signal,
      `MCP readResource "${uri}" on "${this.serverId}" timed out after ${timeoutMs}ms`,
    );
    const contents: RawResourceContent[] = [];
    for (const item of read.contents) {
      contents.push(toResourceContent(item));
    }
    return { contents };
  }

  close(): Promise<void> {
    return this.#client.close();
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

function raceWithSignal<T>(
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

function toResourceContent(item: {
  uri: string;
  name?: string;
  title?: string;
  mimeType?: string;
  text?: string;
  blob?: string;
}): RawResourceContent {
  if ('text' in item && typeof item.text === 'string') {
    const content: RawResourceContent = { uri: item.uri, text: item.text };
    assignResourceMeta(content, item);
    return content;
  }
  const content: RawResourceContent = {
    uri: item.uri,
    blob: 'blob' in item && typeof item.blob === 'string' ? item.blob : '',
  };
  assignResourceMeta(content, item);
  return content;
}

function assignResourceMeta(
  content: RawResourceContent,
  item: {
    name?: string;
    title?: string;
    mimeType?: string;
  },
): void {
  if (item.name !== undefined) {
    content.name = item.name;
  }
  if (item.title !== undefined) {
    content.title = item.title;
  }
  if (item.mimeType !== undefined) {
    content.mimeType = item.mimeType;
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function toInputSchema(value: unknown): Record<string, unknown> {
  if (!isRecord(value)) {
    return { type: 'object' };
  }
  return value;
}

function toCallArguments(input: unknown): Record<string, unknown> {
  if (!isRecord(input)) {
    return {};
  }
  return { ...input };
}
