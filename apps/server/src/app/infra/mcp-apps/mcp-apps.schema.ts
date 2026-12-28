import { z } from 'zod';

/** MCP Apps extension identifier (SEP-1865 / SEP-1724). */
export const MCP_APPS_EXTENSION_ID = 'io.modelcontextprotocol/ui';
/** The only HTML content type currently defined by MCP Apps. */
export const MCP_APP_MIME_TYPE = 'text/html;profile=mcp-app';
export const MCP_APP_URI_SCHEME = 'ui://';
/** Sandboxing is host-owned; an app never gets same-origin or host DOM access. */
export const MCP_APP_FRAME_SANDBOX = 'allow-scripts';
export const MCP_APP_PROTOCOL_VERSION = '2026-01-26';
export const MCP_APP_MAX_HTML_BYTES = 512 * 1024;

export class McpAppValidationError extends Error {
  readonly issues: string[];

  constructor(message: string, issues: string[] = []) {
    super(message);
    this.name = 'McpAppValidationError';
    this.issues = issues;
  }
}

const CSP_DOMAIN_PATTERN =
  /^(?:https?|wss?):\/\/(?:\*\.)?[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)*(?::\d{1,5})?$/i;

/**
 * CSP domain entries are serialized into a CSP header/meta. They must be
 * origins without paths, quotes, semicolons, whitespace or wildcard-all.
 */
export function isSafeCspDomain(value: string): boolean {
  if (value.length === 0 || value.length > 512 || !CSP_DOMAIN_PATTERN.test(value)) {
    return false;
  }
  const portMatch = /:(\d{1,5})$/.exec(value);
  if (portMatch) {
    const port = Number(portMatch[1]);
    if (!Number.isInteger(port) || port < 1 || port > 65_535) {
      return false;
    }
  }
  return true;
}

export function isMcpAppUri(value: string): boolean {
  if (!value.startsWith(MCP_APP_URI_SCHEME) || value.length > 1024) {
    return false;
  }
  if (/\s/.test(value)) {
    return false;
  }
  try {
    const url = new URL(value);
    return url.protocol === 'ui:' && url.hostname.length > 0 && url.username === '';
  } catch {
    return false;
  }
}

export function isHtml5Document(html: string): boolean {
  return /^\uFEFF?(?:<!--[\s\S]*?-->\s*)*(?:<!doctype\s+html\b|<html\b)/i.test(html);
}

const CspDomainSchema = z.string().refine(isSafeCspDomain, {
  message: 'CSP domain must be an http(s)/ws(s) origin or wildcard host',
});

export const McpAppCspSchema = z.object({
  connectDomains: z.array(CspDomainSchema).max(50).optional(),
  resourceDomains: z.array(CspDomainSchema).max(50).optional(),
  frameDomains: z.array(CspDomainSchema).max(50).optional(),
  baseUriDomains: z.array(CspDomainSchema).max(50).optional(),
});
export interface McpAppCsp {
  connectDomains?: string[];
  resourceDomains?: string[];
  frameDomains?: string[];
  baseUriDomains?: string[];
}

const PermissionGrantSchema = z.object({});
export const McpAppPermissionsSchema = z.object({
  camera: PermissionGrantSchema.optional(),
  microphone: PermissionGrantSchema.optional(),
  geolocation: PermissionGrantSchema.optional(),
  clipboardWrite: PermissionGrantSchema.optional(),
});
export interface McpAppPermissions {
  camera?: object;
  microphone?: object;
  geolocation?: object;
  clipboardWrite?: object;
}

const SafeHostnamePattern =
  /^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)*(?::\d{1,5})?$/i;

export const McpAppResourceMetaSchema = z.object({
  csp: McpAppCspSchema.optional(),
  permissions: McpAppPermissionsSchema.optional(),
  domain: z
    .string()
    .min(1)
    .max(255)
    .regex(SafeHostnamePattern, { message: 'invalid dedicated app domain' })
    .optional(),
  prefersBorder: z.boolean().optional(),
});
export interface McpAppResourceMeta {
  csp?: McpAppCsp;
  permissions?: McpAppPermissions;
  domain?: string;
  prefersBorder?: boolean;
}

export const McpAppUriSchema = z.string().refine(isMcpAppUri, {
  message: `UI resource URI must use ${MCP_APP_URI_SCHEME}`,
});

export const McpAppResourceDescriptorSchema = z.object({
  uri: McpAppUriSchema,
  name: z.string().min(1).max(200),
  title: z.string().min(1).max(300).optional(),
  description: z.string().max(4000).optional(),
  mimeType: z.literal(MCP_APP_MIME_TYPE),
  _meta: z.object({ ui: McpAppResourceMetaSchema.optional() }).optional(),
});
export interface McpAppResourceDescriptor {
  uri: string;
  name: string;
  title?: string;
  description?: string;
  mimeType: typeof MCP_APP_MIME_TYPE;
  _meta?: { ui?: McpAppResourceMeta };
}

const BASE64_PATTERN = /^[A-Za-z0-9+/]+={0,2}$/;
const MAX_BASE64_LENGTH = Math.ceil((MCP_APP_MAX_HTML_BYTES * 4) / 3) + 4;

function isPlainBase64(value: string): boolean {
  const compact = value.replace(/\s+/g, '');
  return compact.length > 0 && compact.length % 4 === 0 && BASE64_PATTERN.test(compact);
}

export const McpAppResourceContentSchema = z
  .object({
    uri: McpAppUriSchema,
    name: z.string().min(1).max(200).optional(),
    title: z.string().min(1).max(300).optional(),
    mimeType: z.literal(MCP_APP_MIME_TYPE),
    text: z.string().optional(),
    blob: z.string().max(MAX_BASE64_LENGTH).optional(),
    _meta: z.object({ ui: McpAppResourceMetaSchema.optional() }).optional(),
  })
  .superRefine((content, ctx) => {
    if ((content.text === undefined) === (content.blob === undefined)) {
      ctx.addIssue({
        code: 'custom',
        message: 'UI resource content requires exactly one of text or blob',
        path: ['text'],
      });
      return;
    }
    if (content.text !== undefined) {
      if (content.text.trim().length === 0) {
        ctx.addIssue({
          code: 'custom',
          message: 'UI resource HTML must not be empty',
          path: ['text'],
        });
      } else if (new TextEncoder().encode(content.text).length > MCP_APP_MAX_HTML_BYTES) {
        ctx.addIssue({
          code: 'custom',
          message: 'UI resource HTML exceeds size limit',
          path: ['text'],
        });
      } else if (!isHtml5Document(content.text)) {
        ctx.addIssue({
          code: 'custom',
          message: 'UI resource text must be an HTML5 document',
          path: ['text'],
        });
      }
    }
    if (content.blob !== undefined && !isPlainBase64(content.blob)) {
      ctx.addIssue({ code: 'custom', message: 'UI resource blob must be base64', path: ['blob'] });
    }
  });
export interface McpAppResourceContent {
  uri: string;
  name?: string;
  title?: string;
  mimeType: typeof MCP_APP_MIME_TYPE;
  text?: string;
  blob?: string;
  _meta?: { ui?: McpAppResourceMeta };
}

export interface McpAppResourceReadResult {
  uri: string;
  mimeType: typeof MCP_APP_MIME_TYPE;
  html: string;
  meta?: McpAppResourceMeta;
}

function zodMessage(error: z.ZodError): string {
  return error.issues
    .map((issue) => `${issue.path.join('.') || 'value'}: ${issue.message}`)
    .join('; ');
}

function parseOrThrow<T>(schema: z.ZodType<T>, value: unknown, label: string): T {
  const parsed = schema.safeParse(value);
  if (!parsed.success) {
    throw new McpAppValidationError(
      `Invalid ${label}: ${zodMessage(parsed.error)}`,
      parsed.error.issues.map((issue) => issue.message),
    );
  }
  return parsed.data;
}

export function parseMcpAppResourceDescriptor(value: unknown): McpAppResourceDescriptor {
  return parseOrThrow(McpAppResourceDescriptorSchema, value, 'MCP App resource descriptor');
}

export function parseMcpAppResourceContent(value: unknown): McpAppResourceContent {
  return parseOrThrow(McpAppResourceContentSchema, value, 'MCP App resource content');
}

function decodeHtml(content: McpAppResourceContent): string {
  if (content.text !== undefined) {
    return content.text;
  }
  const html = Buffer.from(content.blob ?? '', 'base64').toString('utf8');
  if (
    html.trim().length === 0 ||
    new TextEncoder().encode(html).length > MCP_APP_MAX_HTML_BYTES ||
    !isHtml5Document(html)
  ) {
    throw new McpAppValidationError(
      'Decoded MCP App HTML is empty, not an HTML5 document, or exceeds size limit',
    );
  }
  return html;
}

/**
 * Validates a `resources/read` result for a specific `ui://` URI and returns
 * the decoded HTML plus UI metadata.
 */
export function parseMcpAppResourceReadResult(uri: string, raw: unknown): McpAppResourceReadResult {
  if (!isMcpAppUri(uri)) {
    throw new McpAppValidationError(`Invalid MCP App resource URI: ${uri}`);
  }
  const contents =
    typeof raw === 'object' &&
    raw !== null &&
    Array.isArray((raw as { contents?: unknown }).contents)
      ? (raw as { contents: unknown[] }).contents
      : null;
  if (contents === null) {
    throw new McpAppValidationError(
      'Invalid MCP App resources/read result: missing contents array',
    );
  }
  const entry = contents.find(
    (item) => typeof item === 'object' && item !== null && (item as { uri?: unknown }).uri === uri,
  );
  if (entry === undefined) {
    throw new McpAppValidationError(`MCP App resource not found in read result: ${uri}`);
  }
  const content = parseMcpAppResourceContent(entry);
  return {
    uri: content.uri,
    mimeType: MCP_APP_MIME_TYPE,
    html: decodeHtml(content),
    ...(content._meta?.ui === undefined ? {} : { meta: content._meta.ui }),
  };
}
