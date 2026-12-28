import { Hono } from 'hono';
import type { WebConfig } from './config.ts';
import {
  forwardedProto,
  logProxyError,
  type ProxyOptions,
  proxyApiRequest,
  REQUEST_ID_HEADER,
  resolveRequestId,
} from './proxy.ts';
import { createStaticHandler } from './static.ts';

export const WEB_HSTS_HEADER = 'max-age=31536000';

const BASE_SECURITY_HEADERS: ReadonlyArray<readonly [string, string]> = [
  ['x-content-type-options', 'nosniff'],
  ['x-frame-options', 'DENY'],
  ['referrer-policy', 'strict-origin-when-cross-origin'],
];

export interface WebAppEnv {
  Variables: {
    traceId: string;
  };
}

export interface CreateAppOptions {
  proxy?: ProxyOptions;
}

function applyResponseHeaders(
  response: Response,
  entries: ReadonlyArray<readonly [string, string]>,
): Response {
  const pending = entries.filter(([key, value]) => response.headers.get(key) !== value);
  if (pending.length === 0) {
    return response;
  }
  try {
    for (const [key, value] of pending) {
      response.headers.set(key, value);
    }
    return response;
  } catch {
    const headers = new Headers(response.headers);
    for (const [key, value] of pending) {
      headers.set(key, value);
    }
    return new Response(response.body, {
      status: response.status,
      statusText: response.statusText,
      headers,
    });
  }
}

function securityHeadersFor(request: Request, traceId: string): Array<readonly [string, string]> {
  const headers: Array<readonly [string, string]> = [
    [REQUEST_ID_HEADER, traceId],
    ...BASE_SECURITY_HEADERS,
  ];
  if (forwardedProto(request) === 'https') {
    headers.push(['strict-transport-security', WEB_HSTS_HEADER]);
  }
  return headers;
}

export function createApp(config: WebConfig, options?: CreateAppOptions): Hono<WebAppEnv> {
  const app = new Hono<WebAppEnv>();
  const serveStatic = createStaticHandler(config.staticDir);
  app.use('*', async (c, next) => {
    const traceId = resolveRequestId(c.req.header(REQUEST_ID_HEADER));
    c.set('traceId', traceId);
    await next();
    c.res = applyResponseHeaders(c.res, securityHeadersFor(c.req.raw, traceId));
  });
  app.onError((err, c) => {
    const traceId = resolveRequestId(c.get('traceId') ?? c.req.header(REQUEST_ID_HEADER));
    const path = new URL(c.req.url).pathname;
    logProxyError(options?.proxy?.logger, {
      msg: 'Web server request failed',
      traceId,
      method: c.req.method,
      path,
      statusCode: 500,
      err,
    });
    const response = Response.json(
      {
        statusCode: 500,
        errorCode: 'INTERNAL_ERROR',
        message: 'Internal Server Error',
        path,
        traceId,
      },
      {
        status: 500,
        headers: { [REQUEST_ID_HEADER]: traceId },
      },
    );
    return applyResponseHeaders(response, securityHeadersFor(c.req.raw, traceId));
  });
  app.get('/healthz', (c) => c.json({ ok: true }));
  app.all('/api/*', (c) => proxyApiRequest(c, config, options?.proxy));
  app.get('*', async (c) =>
    serveStatic(
      new URL(c.req.url).pathname,
      c.req.header('accept-encoding') ?? null,
      c.req.header('if-none-match') ?? null,
    ),
  );
  return app;
}
