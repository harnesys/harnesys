import { renderAgentResultCardHtml, renderApprovalAskHtml } from './mcp-apps.apps.ts';
import {
  isMcpAppUri,
  MCP_APP_FRAME_SANDBOX,
  MCP_APP_MIME_TYPE,
  type McpAppResourceContent,
  type McpAppResourceDescriptor,
  McpAppValidationError,
  parseMcpAppResourceContent,
  parseMcpAppResourceDescriptor,
} from './mcp-apps.schema.ts';

export const HARNESYS_APPROVAL_ASK_URI = 'ui://harnesys/apps/approval-ask';
export const HARNESYS_AGENT_RESULT_URI = 'ui://harnesys/apps/agent-result-card';

export interface McpAppDefinition {
  descriptor: McpAppResourceDescriptor;
  render: (data: unknown) => string;
}

export interface BuiltMcpAppResource {
  descriptor: McpAppResourceDescriptor;
  sandbox: typeof MCP_APP_FRAME_SANDBOX;
  content: McpAppResourceContent;
  readResult: { contents: McpAppResourceContent[] };
}

export interface McpAppToolUiMeta {
  ui: {
    resourceUri: string;
    visibility?: Array<'model' | 'app'>;
  };
}

/** Metadata placed on a tool descriptor to link its results to a UI resource. */
export function mcpAppToolMeta(
  resourceUri: string,
  visibility: Array<'model' | 'app'> = ['model', 'app'],
): McpAppToolUiMeta {
  if (!isMcpAppUri(resourceUri)) {
    throw new McpAppValidationError(`Invalid MCP App resource URI: ${resourceUri}`);
  }
  return { ui: { resourceUri, visibility: [...visibility] } };
}

function buildContent(descriptor: McpAppResourceDescriptor, html: string): McpAppResourceContent {
  const content = parseMcpAppResourceContent({
    uri: descriptor.uri,
    name: descriptor.name,
    ...(descriptor.title === undefined ? {} : { title: descriptor.title }),
    mimeType: MCP_APP_MIME_TYPE,
    text: html,
    ...(descriptor._meta === undefined ? {} : { _meta: descriptor._meta }),
  });
  return content;
}

export class McpAppsRegistry {
  readonly #apps = new Map<string, McpAppDefinition>();

  register(definition: McpAppDefinition): void {
    const descriptor = parseMcpAppResourceDescriptor(definition.descriptor);
    if (this.#apps.has(descriptor.uri)) {
      throw new McpAppValidationError(`MCP App already registered: ${descriptor.uri}`);
    }
    this.#apps.set(descriptor.uri, { descriptor, render: definition.render });
  }

  list(): McpAppResourceDescriptor[] {
    return [...this.#apps.values()].map((entry) => entry.descriptor);
  }

  get(uri: string): McpAppDefinition | undefined {
    return this.#apps.get(uri);
  }

  build(uri: string, data: unknown): BuiltMcpAppResource {
    const definition = this.#apps.get(uri);
    if (definition === undefined) {
      throw new McpAppValidationError(`Unknown MCP App resource: ${uri}`);
    }
    const html = definition.render(data);
    const content = buildContent(definition.descriptor, html);
    return {
      descriptor: definition.descriptor,
      sandbox: MCP_APP_FRAME_SANDBOX,
      content,
      readResult: { contents: [content] },
    };
  }

  readResult(uri: string, data: unknown): { contents: McpAppResourceContent[] } {
    return this.build(uri, data).readResult;
  }
}

export function createHarnesysMcpAppsRegistry(): McpAppsRegistry {
  const registry = new McpAppsRegistry();
  registry.register({
    descriptor: {
      uri: HARNESYS_APPROVAL_ASK_URI,
      name: 'harnesys_approval_ask',
      title: 'Approval / ask form',
      description: 'Interactive approval and ask-user form rendered in a sandboxed frame.',
      mimeType: MCP_APP_MIME_TYPE,
      _meta: { ui: { csp: {}, prefersBorder: false } },
    },
    render: renderApprovalAskHtml,
  });
  registry.register({
    descriptor: {
      uri: HARNESYS_AGENT_RESULT_URI,
      name: 'harnesys_agent_result_card',
      title: 'Agent result card',
      description: 'Read-only card summarizing an agent result with optional detail rows.',
      mimeType: MCP_APP_MIME_TYPE,
      _meta: { ui: { csp: {}, prefersBorder: false } },
    },
    render: renderAgentResultCardHtml,
  });
  return registry;
}
