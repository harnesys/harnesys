export const MCP_APP_MIME_TYPE = 'text/html;profile=mcp-app';
export const MCP_APP_FRAME_SANDBOX = 'allow-scripts';
export const MCP_APP_PROTOCOL_VERSION = '2026-01-26';

export interface McpAppCsp {
  connectDomains?: string[];
  resourceDomains?: string[];
  frameDomains?: string[];
  baseUriDomains?: string[];
}

const CSP_DOMAIN_PATTERN =
  /^(?:https?|wss?):\/\/(?:\*\.)?[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)*(?::\d{1,5})?$/i;

export function isSafeCspDomain(value: string): boolean {
  if (value.length === 0 || value.length > 512 || !CSP_DOMAIN_PATTERN.test(value)) {
    return false;
  }
  const portMatch = /:(\d{1,5})$/.exec(value);
  if (!portMatch) {
    return true;
  }
  const port = Number(portMatch[1]);
  return Number.isInteger(port) && port >= 1 && port <= 65_535;
}

function safeDomains(domains: readonly string[] | undefined): string[] {
  return (domains ?? []).filter((domain) => isSafeCspDomain(domain));
}

/**
 * Host-enforced CSP for an MCP App frame. Only metadata-declared origins are
 * admitted, the sandbox has an opaque origin, and all other sources are
 * locked down. Any CSP already present in the resource HTML is intersected by
 * the browser with this policy.
 */
export function buildMcpAppHostCsp(csp?: McpAppCsp): string {
  const resources = safeDomains(csp?.resourceDomains);
  const connects = safeDomains(csp?.connectDomains);
  const frames = safeDomains(csp?.frameDomains);
  const bases = safeDomains(csp?.baseUriDomains);
  return [
    "default-src 'none'",
    `script-src 'unsafe-inline' ${resources.join(' ')}`.trim(),
    `style-src 'unsafe-inline' ${resources.join(' ')}`.trim(),
    `img-src data: ${resources.join(' ')}`.trim(),
    `font-src ${resources.length > 0 ? resources.join(' ') : "'none'"}`,
    `media-src data: ${resources.join(' ')}`.trim(),
    `connect-src ${connects.length > 0 ? connects.join(' ') : "'none'"}`,
    `frame-src ${frames.length > 0 ? frames.join(' ') : "'none'"}`,
    "object-src 'none'",
    `base-uri ${bases.length > 0 ? bases.join(' ') : "'none'"}`,
    "form-action 'none'",
  ].join('; ');
}

function escapeAttribute(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function cspMetaTag(csp?: McpAppCsp): string {
  return `<meta http-equiv="Content-Security-Policy" content="${escapeAttribute(
    buildMcpAppHostCsp(csp),
  )}">`;
}

/**
 * Injects the host CSP meta tag at the start of the document head so it is
 * active before any resource scripts run. Works for full HTML documents and
 * falls back to inserting after doctype/html when no head exists.
 */
export function injectHostCspIntoHtml(html: string, csp?: McpAppCsp): string {
  const meta = cspMetaTag(csp);
  const head = /<head\b[^>]*>/i.exec(html);
  if (head) {
    const at = head.index + head[0].length;
    return `${html.slice(0, at)}${meta}${html.slice(at)}`;
  }
  const htmlTag = /<html\b[^>]*>/i.exec(html);
  if (htmlTag) {
    const at = htmlTag.index + htmlTag[0].length;
    return `${html.slice(0, at)}<head>${meta}</head>${html.slice(at)}`;
  }
  const doctype = /^\s*<!doctype[^>]*>/i.exec(html);
  if (doctype) {
    const at = doctype.index + doctype[0].length;
    return `${html.slice(0, at)}${meta}${html.slice(at)}`;
  }
  return `${meta}${html}`;
}
