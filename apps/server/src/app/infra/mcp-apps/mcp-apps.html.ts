import { isSafeCspDomain, MCP_APP_FRAME_SANDBOX, type McpAppCsp } from './mcp-apps.schema.ts';
import { APP_RUNTIME_SCRIPT } from './mcp-apps.scripts.ts';

export { AGENT_RESULT_SCRIPT, APP_RUNTIME_SCRIPT, APPROVAL_SCRIPT } from './mcp-apps.scripts.ts';

const HTML_ESCAPES: Record<string, string> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
};

/** Escapes a value for use as HTML text or a quoted HTML attribute. */
export function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (char) => HTML_ESCAPES[char] ?? char);
}

const SENSITIVE_KEY_PATTERN =
  /secret|token|password|passwd|apikey|api_key|authorization|cookie|credential|private[_-]?key/i;

function stripSensitive(value: unknown, depth: number): unknown {
  if (depth > 8) {
    return undefined;
  }
  if (value === null || typeof value === 'string' || typeof value === 'number') {
    return value;
  }
  if (typeof value === 'boolean') {
    return value;
  }
  if (Array.isArray(value)) {
    return value
      .map((item) => stripSensitive(item, depth + 1))
      .filter((item) => item !== undefined);
  }
  if (typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [key, entry] of Object.entries(value)) {
      if (SENSITIVE_KEY_PATTERN.test(key)) {
        continue;
      }
      const cleaned = stripSensitive(entry, depth + 1);
      if (cleaned !== undefined) {
        out[key] = cleaned;
      }
    }
    return out;
  }
  return undefined;
}

/**
 * Serializes data for an inline `<script type="application/json">` element.
 * `<`, `>`, `&` and line separators are escaped so user text can never close
 * the script element or break out into executable HTML.
 */
export function escapeJsonForScript(value: unknown): string {
  const sanitized = stripSensitive(value, 0);
  return JSON.stringify(sanitized ?? null)
    .replace(/</g, '\\u003c')
    .replace(/>/g, '\\u003e')
    .replace(/&/g, '\\u0026')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');
}

function safeDomains(domains: readonly string[] | undefined): string[] {
  return (domains ?? []).filter((domain) => isSafeCspDomain(domain));
}

/**
 * Builds a strict CSP for an MCP App. Only origins declared in resource
 * metadata are admitted; everything else stays locked down. The sandbox has
 * an opaque origin, so `'self'` is deliberately not relied on.
 */
export function buildMcpAppCsp(csp?: McpAppCsp): string {
  const resources = safeDomains(csp?.resourceDomains);
  const connects = safeDomains(csp?.connectDomains);
  const frames = safeDomains(csp?.frameDomains);
  const bases = safeDomains(csp?.baseUriDomains);
  const scriptSrc = ["'unsafe-inline'", ...resources].join(' ');
  const styleSrc = ["'unsafe-inline'", ...resources].join(' ');
  const imgSrc = ['data:', ...resources].join(' ');
  const fontSrc = resources.length > 0 ? resources.join(' ') : "'none'";
  const mediaSrc = ['data:', ...resources].join(' ');
  const connectSrc = connects.length > 0 ? connects.join(' ') : "'none'";
  const frameSrc = frames.length > 0 ? frames.join(' ') : "'none'";
  const baseUri = bases.length > 0 ? bases.join(' ') : "'none'";
  return [
    "default-src 'none'",
    `script-src ${scriptSrc}`,
    `style-src ${styleSrc}`,
    `img-src ${imgSrc}`,
    `font-src ${fontSrc}`,
    `media-src ${mediaSrc}`,
    `connect-src ${connectSrc}`,
    `frame-src ${frameSrc}`,
    "object-src 'none'",
    `base-uri ${baseUri}`,
    "form-action 'none'",
  ].join('; ');
}

export const APP_STYLES = `
:root { color-scheme: light dark; }
* { box-sizing: border-box; }
body {
  margin: 0;
  padding: 14px;
  font: 14px/1.45 ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif;
  color: var(--text-primary, #111827);
  background: var(--bg-primary, #ffffff);
}
@media (prefers-color-scheme: dark) {
  body { color: var(--text-primary, #f3f4f6); background: var(--bg-primary, #111827); }
}
.card { border: 1px solid color-mix(in srgb, currentColor 16%, transparent); border-radius: 12px; padding: 14px; }
h1 { margin: 0 0 8px; font-size: 15px; font-weight: 600; }
p { margin: 0 0 10px; }
.options { display: grid; gap: 8px; margin: 10px 0; }
.option { display: flex; gap: 8px; align-items: flex-start; padding: 8px; border: 1px solid color-mix(in srgb, currentColor 14%, transparent); border-radius: 8px; }
.option input { margin-top: 2px; }
.option-desc { display: block; opacity: 0.72; font-size: 12px; }
textarea { width: 100%; min-height: 68px; padding: 8px; border-radius: 8px; border: 1px solid color-mix(in srgb, currentColor 20%, transparent); background: transparent; color: inherit; font: inherit; }
button { margin-top: 10px; padding: 7px 12px; border: 0; border-radius: 8px; background: #2563eb; color: #fff; font: inherit; font-weight: 500; cursor: pointer; }
button:disabled { opacity: 0.55; cursor: default; }
.status { margin-top: 10px; font-size: 12px; opacity: 0.78; }
.meta { display: flex; flex-wrap: wrap; gap: 6px 12px; margin: 10px 0 0; padding: 0; list-style: none; font-size: 12px; }
.meta dt { font-weight: 600; }
.badge { display: inline-block; padding: 1px 8px; border-radius: 999px; font-size: 11px; background: color-mix(in srgb, currentColor 12%, transparent); }
`.trim();

export interface McpAppDocumentInput {
  title: string;
  data: unknown;
  bodyHtml: string;
  script: string;
  csp?: McpAppCsp;
}

/** Renders a complete, CSP-locked HTML5 document for an MCP App resource. */
export function renderMcpAppDocument(input: McpAppDocumentInput): string {
  const csp = buildMcpAppCsp(input.csp);
  return [
    '<!DOCTYPE html>',
    '<html lang="en">',
    '<head>',
    '<meta charset="utf-8">',
    '<meta name="viewport" content="width=device-width, initial-scale=1">',
    `<meta name="harnesys:mcp-app-sandbox" content="${MCP_APP_FRAME_SANDBOX}">`,
    `<meta http-equiv="Content-Security-Policy" content="${escapeHtml(csp)}">`,
    `<title>${escapeHtml(input.title)}</title>`,
    `<style>${APP_STYLES}</style>`,
    '</head>',
    '<body>',
    input.bodyHtml,
    `<script type="application/json" id="harnesys-mcp-app-data">${escapeJsonForScript(input.data)}</script>`,
    `<script>${APP_RUNTIME_SCRIPT}</script>`,
    `<script>${input.script}</script>`,
    '</body>',
    '</html>',
  ].join('\n');
}
