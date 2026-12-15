import type { Context } from 'hono';
import { proxy } from 'hono/proxy';
import { isPreviewHost, type WebConfig } from './config.ts';

const HOP_BY_HOP_HEADERS = new Set([
  'connection',
  'keep-alive',
  'proxy-authenticate',
  'proxy-authorization',
  'proxy-connection',
  'te',
  'trailer',
  'trailers',
  'transfer-encoding',
  'upgrade',
]);

export async function proxyApiRequest(c: Context, config: WebConfig): Promise<Response> {
  const incoming = new URL(c.req.url);
  const target = new URL(incoming.pathname + incoming.search, config.upstreamOrigin);
  const headers = new Headers(c.req.raw.headers);
  headers.delete('host');
  const forwardedHost = headers.get('x-forwarded-host')?.trim();
  if (!forwardedHost) {
    headers.set('x-forwarded-host', c.req.header('host')?.trim() || incoming.host);
  }
  const forwardedProto = headers.get('x-forwarded-proto')?.trim();
  if (!forwardedProto) {
    headers.set('x-forwarded-proto', incoming.protocol === 'https:' ? 'https' : 'http');
  }
  const response = await proxy(target, {
    ...c.req,
    headers,
  });
  const contentLength = response.headers.get('content-length');
  if (contentLength !== null) {
    response.headers.set('x-upstream-content-length', contentLength);
  }
  return response;
}

export function previewHostOf(request: Request, config: WebConfig): string | null {
  const host = request.headers.get('host')?.trim() ?? '';
  if (isPreviewHost(host, config)) {
    return host;
  }
  const forwarded = request.headers.get('x-forwarded-host');
  if (!forwarded) {
    return null;
  }
  const first = forwarded.split(',')[0]?.trim() ?? '';
  return isPreviewHost(first, config) ? first : null;
}

export function forwardedProto(request: Request): string {
  const incoming = request.headers.get('x-forwarded-proto')?.split(',')[0]?.trim().toLowerCase();
  if (new URL(request.url).protocol === 'https:' || incoming === 'https') {
    return 'https';
  }
  return 'http';
}

export function previewProxyHeaders(request: Request, previewHost: string): Headers {
  const headers = new Headers(request.headers);
  headers.delete('host');
  headers.set('x-forwarded-host', previewHost);
  headers.set('x-forwarded-proto', forwardedProto(request));
  return headers;
}

export function previewWebSocketHeaders(
  request: Request,
  previewHost: string,
): Record<string, string> {
  const connectionTokens = new Set(
    (request.headers.get('connection') ?? '')
      .split(',')
      .map((token) => token.trim().toLowerCase())
      .filter((token) => token !== ''),
  );
  const headers: Record<string, string> = {};
  for (const [name, value] of request.headers) {
    const lower = name.toLowerCase();
    if (
      lower === 'host' ||
      HOP_BY_HOP_HEADERS.has(lower) ||
      lower.startsWith('proxy-') ||
      lower.startsWith('sec-websocket-') ||
      connectionTokens.has(lower)
    ) {
      continue;
    }
    const existing = headers[lower];
    headers[lower] = existing === undefined ? value : `${existing}, ${value}`;
  }
  headers['x-forwarded-host'] = previewHost;
  headers['x-forwarded-proto'] = forwardedProto(request);
  return headers;
}

function fetchWithoutRedirect(request: Request): Promise<Response> {
  return fetch(request, { redirect: 'manual' });
}

export async function proxyPreviewRequest(
  request: Request,
  config: WebConfig,
  previewHost: string,
): Promise<Response> {
  const incoming = new URL(request.url);
  const target = new URL(incoming.pathname + incoming.search, config.upstreamOrigin);
  return proxy(target, {
    raw: request,
    headers: previewProxyHeaders(request, previewHost),
    customFetch: fetchWithoutRedirect,
  });
}

export function upstreamWsUrl(requestUrl: string, upstreamOrigin: string): string {
  const incoming = new URL(requestUrl);
  const upstream = new URL(upstreamOrigin);
  const proto = upstream.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${proto}//${upstream.host}${incoming.pathname}${incoming.search}`;
}

export function isWebsocketUpgrade(request: Request): boolean {
  return request.headers.get('upgrade')?.toLowerCase() === 'websocket';
}
