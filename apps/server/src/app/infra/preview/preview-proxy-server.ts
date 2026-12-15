import { CLIENT_ABORTED_STATUS, Injectable } from '@harnesys/brix';
import type { PreviewSession } from '../../domain/preview/preview-session.ts';
import { injectPreviewBridge } from './preview-bridge-response.ts';
import { previewErrorResponse } from './preview-error-page.ts';
import {
  type LoopbackTarget,
  loopbackTargets,
  previewThemeFromUrl,
  rewriteUpstreamHeaders,
  stripHopByHopHeaders,
  stripPreviewHostQuery,
} from './preview-request.ts';

const NULL_BODY_STATUSES = new Set([204, 205, 304]);
const WEB_SOCKET_HANDSHAKE_HEADERS = [
  'sec-websocket-key',
  'sec-websocket-version',
  'sec-websocket-extensions',
  'sec-websocket-protocol',
  'sec-websocket-accept',
];
const LOOPBACK_HOSTNAMES = new Set(['127.0.0.1', 'localhost', '[::1]', '::1']);

interface UpstreamAttempt {
  response: Response;
  target: LoopbackTarget;
}

@Injectable()
export class PreviewProxyServer {
  async handleHttp(request: Request, session: PreviewSession): Promise<Response> {
    const incoming = new URL(request.url);
    const theme = previewThemeFromUrl(incoming);
    if (session.port === null) {
      return previewErrorResponse(
        502,
        'Dev server unavailable',
        'This preview has no upstream port.',
        { theme },
      );
    }
    const port = session.port;
    const retryHref = `${incoming.pathname}${incoming.search}`;
    const pathAndQuery = stripPreviewHostQuery(retryHref);
    const attempt = await fetchLoopbackUpstream(request, pathAndQuery, port);
    if (attempt === null) {
      if (request.signal.aborted) {
        return new Response(null, { status: CLIENT_ABORTED_STATUS });
      }
      return previewErrorResponse(
        502,
        'Dev server unavailable',
        `The dev server is not reachable on port ${port} at 127.0.0.1 or [::1]. Start it, then retry.`,
        { retryHref, theme, port },
      );
    }
    const { response: upstream, target } = attempt;
    const responseHeaders = new Headers(upstream.headers);
    stripHopByHopHeaders(responseHeaders);
    responseHeaders.delete('x-frame-options');
    sanitizeContentSecurityPolicy(responseHeaders);
    responseHeaders.set('referrer-policy', 'no-referrer');
    const sendBody = request.method !== 'HEAD' && !NULL_BODY_STATUSES.has(upstream.status);
    if (!sendBody && upstream.body !== null) {
      void upstream.body.cancel().catch(() => {});
    }
    const hasBody = upstream.body !== null && request.method !== 'HEAD';
    if (hasBody && responseHeaders.has('content-encoding')) {
      responseHeaders.delete('content-encoding');
      responseHeaders.delete('content-length');
    }
    if (NULL_BODY_STATUSES.has(upstream.status)) {
      responseHeaders.delete('content-length');
    }
    const previewOrigin = incoming.origin;
    rewriteResponseHeaders(responseHeaders, target.port, previewOrigin);
    if (sendBody && upstream.body !== null && shouldInjectHtml(upstream.status, responseHeaders)) {
      const html = await upstream.text();
      const injected = injectPreviewBridge(html);
      responseHeaders.delete('content-length');
      responseHeaders.delete('content-encoding');
      return new Response(injected, {
        status: upstream.status,
        statusText: upstream.statusText,
        headers: responseHeaders,
      });
    }
    return new Response(sendBody ? upstream.body : null, {
      status: upstream.status,
      statusText: upstream.statusText,
      headers: responseHeaders,
    });
  }
}

function shouldInjectHtml(status: number, headers: Headers): boolean {
  if (status >= 300 && status < 400) {
    return false;
  }
  const contentType = headers.get('content-type');
  if (contentType === null) {
    return false;
  }
  const normalized = contentType.trim().toLowerCase();
  return normalized.startsWith('text/html') && !normalized.startsWith('text/event-stream');
}

async function fetchLoopbackUpstream(
  request: Request,
  pathAndQuery: string,
  port: number,
): Promise<UpstreamAttempt | null> {
  const targets = loopbackTargets(port);
  const bodyBranches = request.body === null ? null : request.body.tee();
  for (let index = 0; index < targets.length; index += 1) {
    const target = targets[index];
    if (!target) {
      continue;
    }
    const headers = rewriteUpstreamHeaders(request.headers, target);
    const body = bodyBranches === null ? null : (bodyBranches[index] ?? null);
    try {
      const response = await fetch(
        `${target.origin}${pathAndQuery}`,
        buildFetchInit(request, headers, body),
      );
      return { response, target };
    } catch {
      if (request.signal.aborted) {
        return null;
      }
    }
  }
  return null;
}

function buildFetchInit(
  request: Request,
  headers: Headers,
  body: ReadableStream<Uint8Array> | null,
): RequestInit {
  const init: RequestInit & { duplex?: 'half' } = {
    method: request.method,
    headers,
    redirect: 'manual',
    signal: request.signal,
  };
  if (request.method !== 'GET' && request.method !== 'HEAD' && body !== null) {
    init.body = body;
    init.duplex = 'half';
  }
  return init;
}

function sanitizeContentSecurityPolicy(headers: Headers): void {
  const policy = headers.get('content-security-policy');
  if (policy === null) {
    return;
  }
  const policies = policy
    .split(',')
    .map(stripFrameAncestors)
    .filter((entry) => entry !== '');
  if (policies.length === 0) {
    headers.delete('content-security-policy');
    return;
  }
  headers.set('content-security-policy', policies.join(', '));
}

function stripFrameAncestors(policy: string): string {
  return policy
    .split(';')
    .map((directive) => directive.trim())
    .filter((directive) => directive !== '' && !isFrameAncestorsDirective(directive))
    .join('; ');
}

function isFrameAncestorsDirective(directive: string): boolean {
  const name = directive.split(/\s+/, 1)[0];
  return name?.toLowerCase() === 'frame-ancestors';
}

function rewriteResponseHeaders(headers: Headers, port: number, previewOrigin: string): void {
  const location = headers.get('location');
  if (location !== null) {
    headers.set('location', rewriteLocation(location, port, previewOrigin));
  }
  const cookies = getSetCookies(headers);
  if (cookies.length > 0) {
    headers.delete('set-cookie');
    for (const cookie of cookies) {
      headers.append('set-cookie', stripCookieDomain(cookie));
    }
  }
}

function rewriteLocation(location: string, port: number, previewOrigin: string): string {
  let parsed: URL;
  try {
    parsed = new URL(location, previewOrigin);
  } catch {
    return location;
  }
  if (
    (parsed.protocol === 'http:' || parsed.protocol === 'https:') &&
    LOOPBACK_HOSTNAMES.has(parsed.hostname.toLowerCase()) &&
    (parsed.port || (parsed.protocol === 'https:' ? '443' : '80')) === String(port)
  ) {
    return `${previewOrigin}${parsed.pathname}${parsed.search}${parsed.hash}`;
  }
  return location;
}

function getSetCookies(headers: Headers): string[] {
  const candidate = headers as Headers & { getSetCookie?: () => string[] };
  if (typeof candidate.getSetCookie === 'function') {
    return candidate.getSetCookie();
  }
  const single = headers.get('set-cookie');
  return single ? [single] : [];
}

function stripCookieDomain(cookie: string): string {
  return cookie.replace(/;\s*domain=[^;]*/gi, '');
}

export function buildWebSocketUpstreamHeaders(headers: Headers, target: LoopbackTarget): Headers {
  const outgoing = rewriteUpstreamHeaders(headers, target);
  for (const name of WEB_SOCKET_HANDSHAKE_HEADERS) {
    outgoing.delete(name);
  }
  return outgoing;
}
