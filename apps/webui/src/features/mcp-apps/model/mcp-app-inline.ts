import { isSafeCspDomain, MCP_APP_MIME_TYPE, type McpAppCsp } from './mcp-app-csp';

export const MCP_APP_MAX_HTML_BYTES = 512 * 1024;
const MAX_APPS = 4;
const MAX_DEPTH = 6;
const MAX_URI_LENGTH = 1024;

export interface InlineMcpApp {
  uri: string;
  mimeType: typeof MCP_APP_MIME_TYPE;
  html: string;
  name?: string;
  title?: string;
  csp?: McpAppCsp;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function isMcpAppUri(value: string): boolean {
  if (!value.startsWith('ui://') || value.length > MAX_URI_LENGTH || /\s/.test(value)) {
    return false;
  }
  try {
    const url = new URL(value);
    return url.protocol === 'ui:' && url.hostname.length > 0 && url.username === '';
  } catch {
    return false;
  }
}

export function isHtmlDocument(html: string): boolean {
  return /^\uFEFF?(?:<!--[\s\S]*?-->\s*)*(?:<!doctype\s+html\b|<html\b)/i.test(html);
}

/** Parses a JSON-encoded tool output string when it looks like an object or array. */
export function parseToolOutputPayload(output: unknown): unknown {
  if (typeof output !== 'string') {
    return output;
  }
  const trimmed = output.trim();
  if (!trimmed.startsWith('{') && !trimmed.startsWith('[')) {
    return output;
  }
  try {
    return JSON.parse(trimmed) as unknown;
  } catch {
    return output;
  }
}

function nonEmptyString(value: unknown, max: number): string | undefined {
  if (typeof value !== 'string') {
    return undefined;
  }
  const trimmed = value.trim();
  return trimmed.length > 0 && trimmed.length <= max ? trimmed : undefined;
}

function decodeBase64(blob: string): string | undefined {
  const compact = blob.replace(/\s+/g, '');
  if (compact.length === 0 || compact.length % 4 !== 0 || !/^[A-Za-z0-9+/]+={0,2}$/.test(compact)) {
    return undefined;
  }
  try {
    const binary = atob(compact);
    const bytes = new Uint8Array(binary.length);
    for (let index = 0; index < binary.length; index += 1) {
      bytes[index] = binary.charCodeAt(index);
    }
    return new TextDecoder().decode(bytes);
  } catch {
    return undefined;
  }
}

function validHtmlOf(resource: Record<string, unknown>): string | undefined {
  let html: string | undefined;
  if (typeof resource.text === 'string') {
    html = resource.text;
  } else if (typeof resource.blob === 'string') {
    html = decodeBase64(resource.blob);
  }
  if (html === undefined || html.trim().length === 0) {
    return undefined;
  }
  if (new TextEncoder().encode(html).length > MCP_APP_MAX_HTML_BYTES || !isHtmlDocument(html)) {
    return undefined;
  }
  return html;
}

function safeDomains(value: unknown): string[] | undefined {
  if (!Array.isArray(value)) {
    return undefined;
  }
  const domains = value
    .filter((item): item is string => typeof item === 'string' && isSafeCspDomain(item))
    .slice(0, 50);
  return domains.length > 0 ? domains : undefined;
}

function cspOfMeta(meta: unknown): McpAppCsp | undefined {
  if (!isRecord(meta) || !isRecord(meta.ui) || !isRecord(meta.ui.csp)) {
    return undefined;
  }
  const raw = meta.ui.csp;
  const csp: McpAppCsp = {};
  const connectDomains = safeDomains(raw.connectDomains);
  if (connectDomains) {
    csp.connectDomains = connectDomains;
  }
  const resourceDomains = safeDomains(raw.resourceDomains);
  if (resourceDomains) {
    csp.resourceDomains = resourceDomains;
  }
  const frameDomains = safeDomains(raw.frameDomains);
  if (frameDomains) {
    csp.frameDomains = frameDomains;
  }
  const baseUriDomains = safeDomains(raw.baseUriDomains);
  if (baseUriDomains) {
    csp.baseUriDomains = baseUriDomains;
  }
  return Object.keys(csp).length > 0 ? csp : undefined;
}

function preferredUriOfMeta(meta: unknown): string | undefined {
  if (!isRecord(meta)) {
    return undefined;
  }
  const nested = isRecord(meta.ui) ? meta.ui.resourceUri : undefined;
  const candidate = nested !== undefined ? nested : meta['ui/resourceUri'];
  return typeof candidate === 'string' && isMcpAppUri(candidate) ? candidate : undefined;
}

interface ParseContext {
  apps: Map<string, InlineMcpApp>;
  preferred: Set<string>;
}

function addEmbeddedResource(context: ParseContext, item: Record<string, unknown>): void {
  if (context.apps.size >= MAX_APPS) {
    return;
  }
  const resource = item.resource;
  if (!isRecord(resource) || resource.mimeType !== MCP_APP_MIME_TYPE) {
    return;
  }
  if (typeof resource.uri !== 'string' || !isMcpAppUri(resource.uri)) {
    return;
  }
  const html = validHtmlOf(resource);
  if (html === undefined) {
    return;
  }
  const name = nonEmptyString(resource.name, 200) ?? nonEmptyString(item.name, 200);
  const title =
    nonEmptyString(resource.title, 300) ??
    nonEmptyString(item.title, 300) ??
    nonEmptyString(resource.name, 300) ??
    nonEmptyString(item.name, 300);
  if (context.apps.has(resource.uri)) {
    return;
  }
  const csp = cspOfMeta(resource._meta) ?? cspOfMeta(item._meta);
  context.apps.set(resource.uri, {
    uri: resource.uri,
    mimeType: MCP_APP_MIME_TYPE,
    html,
    ...(name === undefined ? {} : { name }),
    ...(title === undefined ? {} : { title }),
    ...(csp === undefined ? {} : { csp }),
  });
}

function collectInlineApps(context: ParseContext, node: unknown, depth: number): void {
  if (depth > MAX_DEPTH || context.apps.size >= MAX_APPS || node === null || node === undefined) {
    return;
  }
  if (typeof node === 'string') {
    const parsed = parseToolOutputPayload(node);
    if (parsed !== node) {
      collectInlineApps(context, parsed, depth + 1);
    }
    return;
  }
  if (Array.isArray(node)) {
    for (const item of node) {
      collectInlineApps(context, item, depth + 1);
    }
    return;
  }
  if (!isRecord(node)) {
    return;
  }
  const preferred = preferredUriOfMeta(node._meta);
  if (preferred !== undefined) {
    context.preferred.add(preferred);
  }
  if (node.type === 'resource' && isRecord(node.resource)) {
    addEmbeddedResource(context, node);
    return;
  }
  for (const value of Object.values(node)) {
    if (context.apps.size >= MAX_APPS) {
      return;
    }
    collectInlineApps(context, value, depth + 1);
  }
}

/**
 * Extracts validated inline MCP App HTML resources from a tool result. Only
 * embedded `resource` content with `text/html;profile=mcp-app` is rendered;
 * external `ui://` references are left to an MCP connection to resolve.
 */
export function parseInlineMcpApps(output: unknown): InlineMcpApp[] {
  const context: ParseContext = { apps: new Map(), preferred: new Set() };
  collectInlineApps(context, output, 0);
  const apps = [...context.apps.values()];
  if (context.preferred.size === 0) {
    return apps;
  }
  const matched = apps.filter((app) => context.preferred.has(app.uri));
  return matched.length > 0 ? matched : apps;
}
