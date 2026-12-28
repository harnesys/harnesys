import { getSkillPrompt, listSkillPrompts, parsePromptArguments } from './mcp-prompts.ts';
import { handleToolsCall, handleToolsList } from './mcp-protocol.tools.ts';
import {
  isJsonRpcId,
  isRecord,
  jsonRpcFailure,
  jsonRpcSuccess,
  MCP_DEFAULT_PROTOCOL_VERSION,
  MCP_LOG_LEVELS,
  MCP_SUPPORTED_PROTOCOL_VERSIONS,
  McpErrorCodes,
  type McpJsonRpcFailure,
  type McpJsonRpcId,
  type McpJsonRpcResponse,
  McpProtocolError,
  type McpServerInfo,
} from './mcp-protocol.types.ts';
import {
  createMcpResourceRegistry,
  createSkillsResourceProvider,
  type McpResourceProvider,
  type McpResourceRegistry,
} from './mcp-resources.ts';
import type { McpTokenPrincipal } from './scoped-token.ts';
import type { McpElicitationFn, McpToolHost } from './tool-host.types.ts';

export * from './mcp-protocol.types.ts';
export type { McpResourceProvider } from './mcp-resources.ts';

export interface McpProtocolRequestOptions {
  signal?: AbortSignal;
  elicit?: McpElicitationFn;
}

export interface McpProtocolHandlerOptions {
  host: McpToolHost;
  resources?: readonly McpResourceProvider[];
  pageSize?: number;
  serverInfo?: McpServerInfo;
  defaultProtocolVersion?: string;
  instructions?: string;
}

export interface McpProtocolHandler {
  handle(
    scope: McpTokenPrincipal,
    payload: unknown,
    options?: McpProtocolRequestOptions,
  ): Promise<McpJsonRpcResponse | McpJsonRpcResponse[] | null>;
}

const DEFAULT_SERVER_INFO: McpServerInfo = { name: 'harnesys', version: '1.0.0' };
const DEFAULT_INSTRUCTIONS =
  'Harnesys MCP server exposing organization agent tools, skill resources/prompts, and MCP Apps ui:// resources.';
const SKILL_FILE_TEMPLATE = {
  uriTemplate: 'harnesys://skills/{skillId}/{path}',
  name: 'skill-file',
  title: 'Skill file',
  description:
    'Read a file inside a skill folder. Use resources/list to discover skill ids; path is relative to the skill root.',
  mimeType: 'text/markdown',
};

function paramsRecordOf(params: unknown): Record<string, unknown> {
  if (params === undefined || params === null) {
    return {};
  }
  if (!isRecord(params)) {
    throw new McpProtocolError(McpErrorCodes.invalidParams, 'params must be an object');
  }
  return params;
}

function stringParam(params: Record<string, unknown>, key: string): string {
  const value = params[key];
  if (typeof value !== 'string' || value.trim().length === 0) {
    throw new McpProtocolError(McpErrorCodes.invalidParams, `${key} is required`);
  }
  return value;
}

class DefaultMcpProtocolHandler implements McpProtocolHandler {
  private readonly registry: McpResourceRegistry;
  private readonly host: McpToolHost;
  private readonly serverInfo: McpServerInfo;
  private readonly defaultProtocolVersion: string;
  private readonly instructions: string;
  private readonly pageSize: number | undefined;

  constructor(options: McpProtocolHandlerOptions) {
    this.host = options.host;
    this.serverInfo = options.serverInfo ?? DEFAULT_SERVER_INFO;
    this.defaultProtocolVersion = options.defaultProtocolVersion ?? MCP_DEFAULT_PROTOCOL_VERSION;
    this.instructions = options.instructions ?? DEFAULT_INSTRUCTIONS;
    this.pageSize = options.pageSize;
    this.registry = createMcpResourceRegistry([
      ...(options.resources ?? []),
      createSkillsResourceProvider(options.host),
    ]);
  }

  async handle(
    scope: McpTokenPrincipal,
    payload: unknown,
    options?: McpProtocolRequestOptions,
  ): Promise<McpJsonRpcResponse | McpJsonRpcResponse[] | null> {
    if (Array.isArray(payload)) {
      if (payload.length === 0) {
        return jsonRpcFailure(null, McpErrorCodes.invalidRequest, 'Invalid Request');
      }
      const responses: McpJsonRpcResponse[] = [];
      for (const message of payload) {
        const response = await this.handleOne(scope, message, options);
        if (response !== null) {
          responses.push(response);
        }
      }
      return responses.length > 0 ? responses : null;
    }
    return this.handleOne(scope, payload, options);
  }

  private async handleOne(
    scope: McpTokenPrincipal,
    raw: unknown,
    options: McpProtocolRequestOptions | undefined,
  ): Promise<McpJsonRpcResponse | null> {
    if (!isRecord(raw) || raw.jsonrpc !== '2.0' || typeof raw.method !== 'string') {
      return jsonRpcFailure(null, McpErrorCodes.invalidRequest, 'Invalid Request');
    }
    const method = raw.method;
    if (method.startsWith('notifications/')) {
      return null;
    }
    const hasId = Object.hasOwn(raw, 'id') && raw.id !== undefined;
    if (!hasId) {
      return null;
    }
    if (!isJsonRpcId(raw.id)) {
      return jsonRpcFailure(null, McpErrorCodes.invalidRequest, 'Invalid Request');
    }
    const id: McpJsonRpcId = raw.id;
    try {
      const result = await this.dispatch(scope, method, raw.params, options);
      return jsonRpcSuccess(id, result);
    } catch (error) {
      return failureFromError(id, error);
    }
  }

  private async dispatch(
    scope: McpTokenPrincipal,
    method: string,
    params: unknown,
    options: McpProtocolRequestOptions | undefined,
  ): Promise<unknown> {
    switch (method) {
      case 'initialize':
        return this.initialize(params);
      case 'ping':
        return {};
      case 'tools/list':
        return handleToolsList({
          host: this.host,
          scope,
          params,
          ...(this.pageSize === undefined ? {} : { pageSize: this.pageSize }),
        });
      case 'tools/call':
        return handleToolsCall({
          host: this.host,
          scope,
          params,
          ...(options?.signal === undefined ? {} : { signal: options.signal }),
          ...(options?.elicit === undefined ? {} : { elicit: options.elicit }),
        });
      case 'resources/list':
        paramsRecordOf(params);
        return { resources: await this.registry.list(scope) };
      case 'resources/read':
        return this.readResource(scope, params, options?.signal);
      case 'resources/templates/list':
        paramsRecordOf(params);
        return { resourceTemplates: [{ ...SKILL_FILE_TEMPLATE }] };
      case 'logging/setLevel':
        return this.setLogLevel(params);
      case 'prompts/list':
        paramsRecordOf(params);
        return { prompts: await listSkillPrompts(this.host, scope) };
      case 'prompts/get':
        return this.getPrompt(scope, params);
      default:
        throw new McpProtocolError(McpErrorCodes.methodNotFound, `Method not found: ${method}`);
    }
  }

  private negotiateProtocolVersion(requested: unknown): string {
    const supported = MCP_SUPPORTED_PROTOCOL_VERSIONS as readonly string[];
    if (typeof requested === 'string' && supported.includes(requested)) {
      return requested;
    }
    return supported.includes(this.defaultProtocolVersion)
      ? this.defaultProtocolVersion
      : MCP_DEFAULT_PROTOCOL_VERSION;
  }

  private initialize(params: unknown): Record<string, unknown> {
    const parsed = paramsRecordOf(params);
    return {
      protocolVersion: this.negotiateProtocolVersion(parsed.protocolVersion),
      capabilities: {
        tools: { listChanged: false },
        resources: { subscribe: false, listChanged: false },
        prompts: { listChanged: false },
        logging: {},
      },
      serverInfo: this.serverInfo,
      instructions: this.instructions,
    };
  }

  private setLogLevel(params: unknown): Record<string, never> {
    const parsed = paramsRecordOf(params);
    const level = parsed.level;
    if (typeof level !== 'string' || !(MCP_LOG_LEVELS as readonly string[]).includes(level)) {
      throw new McpProtocolError(
        McpErrorCodes.invalidParams,
        'level must be one of: debug, info, notice, warning, error, critical, alert, emergency',
      );
    }
    return {};
  }

  private async readResource(
    scope: McpTokenPrincipal,
    params: unknown,
    signal: AbortSignal | undefined,
  ): Promise<unknown> {
    const parsed = paramsRecordOf(params);
    const uri = stringParam(parsed, 'uri');
    const result = await this.registry.read(scope, uri, signal);
    if (result === null) {
      throw new McpProtocolError(McpErrorCodes.resourceNotFound, `resource not found: ${uri}`);
    }
    return result;
  }

  private async getPrompt(scope: McpTokenPrincipal, params: unknown): Promise<unknown> {
    const parsed = paramsRecordOf(params);
    const name = stringParam(parsed, 'name');
    const args = parsePromptArguments(parsed);
    const result = await getSkillPrompt({ host: this.host, scope, name, args });
    if (result === null) {
      throw new McpProtocolError(McpErrorCodes.invalidParams, `unknown prompt: ${name}`);
    }
    return result;
  }
}

function failureFromError(id: McpJsonRpcId, error: unknown): McpJsonRpcFailure {
  if (error instanceof McpProtocolError) {
    return jsonRpcFailure(id, error.code, error.message, error.data);
  }
  const message = error instanceof Error ? error.message : String(error);
  return jsonRpcFailure(id, McpErrorCodes.internalError, message);
}

export function createMcpProtocolHandler(options: McpProtocolHandlerOptions): McpProtocolHandler {
  return new DefaultMcpProtocolHandler(options);
}
