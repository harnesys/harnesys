import { CLIENT_ABORTED_STATUS, Injectable } from '@harnesys/brix';
import type { PreviewSession } from '../../domain/preview/preview-session.ts';
import { previewErrorResponse } from './preview-error-page.ts';
import { loopbackOrigin, rewriteUpstreamHeaders, stripHopByHopHeaders } from './preview-request.ts';

const NULL_BODY_STATUSES = new Set([204, 205, 304]);
const WEB_SOCKET_HANDSHAKE_HEADERS = [
  'sec-websocket-key',
  'sec-websocket-version',
  'sec-websocket-extensions',
  'sec-websocket-protocol',
  'sec-websocket-accept',
];
const LOOPBACK_HOSTNAMES = new Set(['127.0.0.1', 'localhost', '[::1]', '::1']);

@Injectable()
export class PreviewProxyServer {
  async handleHttp(request: Request, session: PreviewSession): Promise<Response> {
    if (session.port === null) {
      return previewErrorResponse(
        502,
        'Dev server unavailable',
        'This preview has no upstream port.',
      );
    }
    const port = session.port;
    const incoming = new URL(request.url);
    const upstreamUrl = `${loopbackOrigin(port)}${incoming.pathname}${incoming.search}`;
    const headers = rewriteUpstreamHeaders(request.headers, port);
    let upstream: Response;
    try {
      upstream = await fetch(upstreamUrl, buildFetchInit(request, headers));
    } catch {
      if (request.signal.aborted) {
        return new Response(null, { status: CLIENT_ABORTED_STATUS });
      }
      return previewErrorResponse(
        502,
        'Dev server unavailable',
        `The dev server is not running on port ${port}. Start it, then retry.`,
        { retryHref: `${incoming.pathname}${incoming.search}` },
      );
    }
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
    rewriteResponseHeaders(responseHeaders, port, previewOrigin);
    return new Response(sendBody ? upstream.body : null, {
      status: upstream.status,
      statusText: upstream.statusText,
      headers: responseHeaders,
    });
  }
}

function buildFetchInit(request: Request, headers: Headers): RequestInit {
  const init: RequestInit & { duplex?: 'half' } = {
    method: request.method,
    headers,
    redirect: 'manual',
    signal: request.signal,
  };
  if (request.method !== 'GET' && request.method !== 'HEAD' && request.body !== null) {
    init.body = request.body;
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

export function buildWebSocketUpstreamHeaders(headers: Headers, port: number): Headers {
  const outgoing = rewriteUpstreamHeaders(headers, port);
  for (const name of WEB_SOCKET_HANDSHAKE_HEADERS) {
    outgoing.delete(name);
  }
  return outgoing;
}
