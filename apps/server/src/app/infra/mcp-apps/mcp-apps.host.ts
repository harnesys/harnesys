import {
  isMcpAppUri,
  MCP_APP_MIME_TYPE,
  type McpAppResourceDescriptor,
  type McpAppResourceReadResult,
  McpAppValidationError,
  parseMcpAppResourceContent,
  parseMcpAppResourceDescriptor,
  parseMcpAppResourceReadResult,
} from './mcp-apps.schema.ts';

export type McpAppToolVisibility = 'model' | 'app';

export interface ParsedMcpAppTool {
  name: string;
  description?: string;
  inputSchema?: Record<string, unknown>;
  ui?: {
    resourceUri?: string;
    visibility: McpAppToolVisibility[];
  };
}

export interface ParsedMcpToolsList {
  tools: ParsedMcpAppTool[];
  modelVisible: ParsedMcpAppTool[];
  appVisible: ParsedMcpAppTool[];
}

export interface McpAppResourceRef {
  uri: string;
  mimeType: typeof MCP_APP_MIME_TYPE;
  source: 'tool_meta' | 'result_meta' | 'resource_link' | 'embedded_resource';
  name?: string;
  title?: string;
  description?: string;
  html?: string;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function readString(record: Record<string, unknown>, key: string): string | undefined {
  const value = record[key];
  return typeof value === 'string' && value.length > 0 ? value : undefined;
}

function parseVisibility(value: unknown): McpAppToolVisibility[] | undefined {
  if (!Array.isArray(value)) {
    return undefined;
  }
  const items: McpAppToolVisibility[] = [];
  for (const entry of value) {
    if ((entry === 'model' || entry === 'app') && !items.includes(entry)) {
      items.push(entry);
    }
  }
  return items;
}

function toolUiMetaOf(meta: unknown): Record<string, unknown> | undefined {
  if (!isRecord(meta) || !isRecord(meta.ui)) {
    return undefined;
  }
  return meta.ui;
}

function toolResourceUriOf(meta: unknown, toolName: string): string | undefined {
  if (!isRecord(meta)) {
    return undefined;
  }
  const uiMeta = toolUiMetaOf(meta);
  const nested = uiMeta?.resourceUri;
  const legacy = meta['ui/resourceUri'];
  const candidate = nested !== undefined ? nested : legacy;
  if (candidate === undefined) {
    return undefined;
  }
  if (typeof candidate !== 'string' || !isMcpAppUri(candidate)) {
    throw new McpAppValidationError(
      `Invalid MCP App resource URI on tool ${toolName}: ${JSON.stringify(candidate)}`,
    );
  }
  return candidate;
}

function parseTool(value: unknown): ParsedMcpAppTool {
  if (!isRecord(value) || typeof value.name !== 'string' || value.name.length === 0) {
    throw new McpAppValidationError('Invalid MCP tools/list entry: missing tool name');
  }
  const meta = value._meta;
  const resourceUri = toolResourceUriOf(meta, value.name);
  const visibility = parseVisibility(toolUiMetaOf(meta)?.visibility);
  const description = readString(value, 'description');
  const tool: ParsedMcpAppTool = { name: value.name };
  if (description !== undefined) {
    tool.description = description;
  }
  if (isRecord(value.inputSchema)) {
    tool.inputSchema = value.inputSchema;
  }
  if (resourceUri !== undefined || visibility !== undefined) {
    tool.ui = {
      ...(resourceUri === undefined ? {} : { resourceUri }),
      visibility: visibility ?? ['model', 'app'],
    };
  }
  return tool;
}

/**
 * Parses a `tools/list` result (raw JSON-RPC result) and splits tools into
 * model-visible and app-visible sets using `_meta.ui.visibility`.
 */
export function parseMcpToolsList(raw: unknown): ParsedMcpToolsList {
  if (!isRecord(raw) || !Array.isArray(raw.tools)) {
    throw new McpAppValidationError('Invalid MCP tools/list result: missing tools array');
  }
  const tools = (raw.tools as unknown[]).map(parseTool);
  const visibilityOf = (tool: ParsedMcpAppTool): McpAppToolVisibility[] =>
    tool.ui?.visibility ?? ['model', 'app'];
  return {
    tools,
    modelVisible: tools.filter((tool) => visibilityOf(tool).includes('model')),
    appVisible: tools.filter((tool) => visibilityOf(tool).includes('app')),
  };
}

/** Lists UI descriptors from a `resources/list` result, ignoring non-UI resources. */
export function parseUiResourceDescriptors(raw: unknown): McpAppResourceDescriptor[] {
  if (!isRecord(raw) || !Array.isArray(raw.resources)) {
    throw new McpAppValidationError('Invalid MCP resources/list result: missing resources array');
  }
  const out: McpAppResourceDescriptor[] = [];
  for (const item of raw.resources as unknown[]) {
    if (!isRecord(item) || item.mimeType !== MCP_APP_MIME_TYPE) {
      continue;
    }
    out.push(parseMcpAppResourceDescriptor(item));
  }
  return out;
}

function addRef(refs: Map<string, McpAppResourceRef>, ref: McpAppResourceRef): void {
  const existing = refs.get(ref.uri);
  if (existing === undefined) {
    refs.set(ref.uri, ref);
    return;
  }
  refs.set(ref.uri, {
    ...existing,
    ...(existing.name === undefined && ref.name !== undefined ? { name: ref.name } : {}),
    ...(existing.title === undefined && ref.title !== undefined ? { title: ref.title } : {}),
    ...(existing.description === undefined && ref.description !== undefined
      ? { description: ref.description }
      : {}),
    ...(existing.html === undefined && ref.html !== undefined ? { html: ref.html } : {}),
  });
}

function addMetaRef(
  refs: Map<string, McpAppResourceRef>,
  meta: unknown,
  source: 'result_meta',
): void {
  if (!isRecord(meta)) {
    return;
  }
  const uiMeta = isRecord(meta.ui) ? meta.ui : undefined;
  const candidate = uiMeta?.resourceUri !== undefined ? uiMeta.resourceUri : meta['ui/resourceUri'];
  if (typeof candidate === 'string' && isMcpAppUri(candidate)) {
    addRef(refs, { uri: candidate, mimeType: MCP_APP_MIME_TYPE, source });
  }
}

function addResourceLinkRef(
  refs: Map<string, McpAppResourceRef>,
  item: Record<string, unknown>,
): void {
  if (
    item.mimeType !== MCP_APP_MIME_TYPE ||
    typeof item.uri !== 'string' ||
    !isMcpAppUri(item.uri)
  ) {
    return;
  }
  const name = readString(item, 'name');
  const title = readString(item, 'title');
  const description = readString(item, 'description');
  addRef(refs, {
    uri: item.uri,
    mimeType: MCP_APP_MIME_TYPE,
    source: 'resource_link',
    ...(name === undefined ? {} : { name }),
    ...(title === undefined ? {} : { title }),
    ...(description === undefined ? {} : { description }),
  });
}

function addEmbeddedResourceRef(
  refs: Map<string, McpAppResourceRef>,
  item: Record<string, unknown>,
): void {
  const resource = item.resource;
  if (!isRecord(resource) || resource.mimeType !== MCP_APP_MIME_TYPE) {
    return;
  }
  if (typeof resource.uri !== 'string' || !isMcpAppUri(resource.uri)) {
    return;
  }
  try {
    const content = parseMcpAppResourceContent(resource);
    const html =
      content.text !== undefined
        ? content.text
        : Buffer.from(content.blob ?? '', 'base64').toString('utf8');
    addRef(refs, {
      uri: content.uri,
      mimeType: MCP_APP_MIME_TYPE,
      source: 'embedded_resource',
      html,
      ...(content.name === undefined ? {} : { name: content.name }),
      ...(content.title === undefined ? {} : { title: content.title }),
    });
  } catch {
    // Malformed embedded UI content is ignored; only validated apps render.
  }
}

/**
 * Finds MCP App UI resource references linked to a tool result. Canonical
 * linkage is the tool descriptor `_meta.ui.resourceUri`; this helper also
 * recognizes tool-result `_meta`, `resource_link` content items and embedded
 * `resource` content items carrying `text/html;profile=mcp-app`.
 */
export function findMcpAppResourceRefs(
  toolResult: unknown,
  options: { toolResourceUri?: string } = {},
): McpAppResourceRef[] {
  const refs = new Map<string, McpAppResourceRef>();
  if (options.toolResourceUri !== undefined && isMcpAppUri(options.toolResourceUri)) {
    addRef(refs, {
      uri: options.toolResourceUri,
      mimeType: MCP_APP_MIME_TYPE,
      source: 'tool_meta',
    });
  }
  if (!isRecord(toolResult)) {
    return [...refs.values()];
  }
  addMetaRef(refs, toolResult._meta, 'result_meta');
  const content = toolResult.content;
  if (Array.isArray(content)) {
    for (const item of content as unknown[]) {
      if (!isRecord(item)) {
        continue;
      }
      if (item.type === 'resource_link') {
        addResourceLinkRef(refs, item);
      } else if (item.type === 'resource') {
        addEmbeddedResourceRef(refs, item);
      }
    }
  }
  return [...refs.values()];
}

/** Reads and validates an MCP App resource from any MCP connection-like port. */
export async function readMcpAppResource(
  connection: { readResource(uri: string): Promise<unknown> },
  uri: string,
): Promise<McpAppResourceReadResult> {
  if (!isMcpAppUri(uri)) {
    throw new McpAppValidationError(`Invalid MCP App resource URI: ${uri}`);
  }
  return parseMcpAppResourceReadResult(uri, await connection.readResource(uri));
}
