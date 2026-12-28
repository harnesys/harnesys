import type { Context } from 'hono';
import { proxy } from 'hono/proxy';
import { isPreviewHost, type WebConfig } from './config.ts';
import { compressHttpResponse } from './response-compression.ts';

export const REQUEST_ID_HEADER = 'x-request-id';

const REQUEST_ID_PATTERN = /^[A-Za-z0-9._-]{1,128}$/;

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

export interface ProxyErrorDetail {
  name?: string;
  message: string;
  stack?: string;
}

export interface ProxyErrorLogEntry {
  level: 'error';
  time: string;
  service: 'webui-proxy';
  msg: string;
  traceId: string;
  method: string;
  path: string;
  statusCode: number;
  err: ProxyErrorDetail;
}

export interface ProxyLogger {
  write(line: string): void;
}

export type ProxyFetch = (request: Request) => Promise<Response>;

export interface ProxyOptions {
  logger?: ProxyLogger;
  fetch?: ProxyFetch;
}

const defaultProxyLogger: ProxyLogger = {
  write(line: string): void {
    process.stderr.write(line);
  },
};

export function resolveRequestId(header: string | null | undefined): string {
  if (typeof header === 'string' && REQUEST_ID_PATTERN.test(header)) {
    return header;
  }
  return crypto.randomUUID();
}

function serializeError(err: unknown): ProxyErrorDetail {
  if (err instanceof Error) {
    const serialized: ProxyErrorDetail = {
      name: err.name,
      message: err.message,
    };
    if (err.stack !== undefined) {
      serialized.stack = err.stack;
    }
    return serialized;
  }
  return { message: String(err) };
}

export function logProxyError(
  logger: ProxyLogger | undefined,
  args: {
    msg: string;
    traceId: string;
    method: string;
    path: string;
    statusCode: number;
    err: unknown;
  },
): void {
  const entry: ProxyErrorLogEntry = {
    level: 'error',
    time: new Date().toISOString(),
    service: 'webui-proxy',
    msg: args.msg,
    traceId: args.traceId,
    method: args.method,
    path: args.path,
    statusCode: args.statusCode,
    err: serializeError(args.err),
  };
  (logger ?? defaultProxyLogger).write(`${JSON.stringify(entry)}\n`);
}

function ensureRequestIdHeader(response: Response, traceId: string): Response {
  if (response.headers.get(REQUEST_ID_HEADER) === traceId) {
    return response;
  }
  try {
    response.headers.set(REQUEST_ID_HEADER, traceId);
    return response;
  } catch {
    const headers = new Headers(response.headers);
    headers.set(REQUEST_ID_HEADER, traceId);
    return new Response(response.body, {
      status: response.status,
      statusText: response.statusText,
      headers,
    });
  }
}

function badGatewayResponse(path: string, traceId: string): Response {
  return Response.json(
    {
      statusCode: 502,
      errorCode: 'BAD_GATEWAY',
      message: 'Upstream host unavailable',
      path,
      traceId,
    },
    {
      status: 502,
      headers: { [REQUEST_ID_HEADER]: traceId },
    },
  );
}

export async function proxyApiRequest(
  c: Context,
  config: WebConfig,
  options?: ProxyOptions,
): Promise<Response> {
  const incoming = new URL(c.req.url);
  const target = new URL(incoming.pathname + incoming.search, config.upstreamOrigin);
  const existingTraceId = c.get('traceId');
  const traceId = resolveRequestId(
    typeof existingTraceId === 'string' ? existingTraceId : c.req.header(REQUEST_ID_HEADER),
  );
  const acceptEncoding = c.req.header('accept-encoding') ?? null;
  const headers = new Headers(c.req.raw.headers);
  headers.delete('host');
  headers.set(REQUEST_ID_HEADER, traceId);
  const forwardedHost = headers.get('x-forwarded-host')?.trim();
  if (!forwardedHost) {
    headers.set('x-forwarded-host', c.req.header('host')?.trim() || incoming.host);
  }
  const forwardedProto = headers.get('x-forwarded-proto')?.trim();
  if (!forwardedProto) {
    headers.set('x-forwarded-proto', incoming.protocol === 'https:' ? 'https' : 'http');
  }
  let response: Response;
  try {
    response = await proxy(target, {
      ...c.req,
      headers,
      ...(options?.fetch !== undefined ? { customFetch: options.fetch } : {}),
    });
  } catch (err) {
    logProxyError(options?.logger, {
      msg: 'Upstream API proxy failed',
      traceId,
      method: c.req.method,
      path: incoming.pathname,
      statusCode: 502,
      err,
    });
    return badGatewayResponse(incoming.pathname, traceId);
  }
  const contentLength = response.headers.get('content-length');
  if (contentLength !== null) {
    response.headers.set('x-upstream-content-length', contentLength);
  }
  const traced = ensureRequestIdHeader(response, traceId);
  return compressHttpResponse(traced, {
    method: c.req.method,
    acceptEncoding,
  });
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

export function previewProxyHeaders(
  request: Request,
  previewHost: string,
  traceId?: string,
): Headers {
  const headers = new Headers(request.headers);
  headers.delete('host');
  headers.set('x-forwarded-host', previewHost);
  headers.set('x-forwarded-proto', forwardedProto(request));
  if (traceId !== undefined) {
    headers.set(REQUEST_ID_HEADER, traceId);
  }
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
  options?: ProxyOptions,
): Promise<Response> {
  const incoming = new URL(request.url);
  const target = new URL(incoming.pathname + incoming.search, config.upstreamOrigin);
  const traceId = resolveRequestId(request.headers.get(REQUEST_ID_HEADER));
  try {
    const response = await proxy(target, {
      raw: request,
      headers: previewProxyHeaders(request, previewHost, traceId),
      customFetch: options?.fetch ?? fetchWithoutRedirect,
    });
    return ensureRequestIdHeader(response, traceId);
  } catch (err) {
    logProxyError(options?.logger, {
      msg: 'Upstream preview proxy failed',
      traceId,
      method: request.method,
      path: incoming.pathname,
      statusCode: 502,
      err,
    });
    return badGatewayResponse(incoming.pathname, traceId);
  }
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
