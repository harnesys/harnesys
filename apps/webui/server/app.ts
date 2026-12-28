import { Hono } from 'hono';
import type { WebConfig } from './config.ts';
import {
  logProxyError,
  type ProxyOptions,
  proxyApiRequest,
  REQUEST_ID_HEADER,
  resolveRequestId,
} from './proxy.ts';
import { createStaticHandler } from './static.ts';

export interface WebAppEnv {
  Variables: {
    traceId: string;
  };
}

export interface CreateAppOptions {
  proxy?: ProxyOptions;
}

export function createApp(config: WebConfig, options?: CreateAppOptions): Hono<WebAppEnv> {
  const app = new Hono<WebAppEnv>();
  const serveStatic = createStaticHandler(config.staticDir);
  app.use('*', async (c, next) => {
    const traceId = resolveRequestId(c.req.header(REQUEST_ID_HEADER));
    c.set('traceId', traceId);
    await next();
    if (c.res.headers.get(REQUEST_ID_HEADER) !== traceId) {
      try {
        c.res.headers.set(REQUEST_ID_HEADER, traceId);
      } catch {
        const headers = new Headers(c.res.headers);
        headers.set(REQUEST_ID_HEADER, traceId);
        c.res = new Response(c.res.body, {
          status: c.res.status,
          statusText: c.res.statusText,
          headers,
        });
      }
    }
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
    return Response.json(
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
  });
  app.get('/healthz', (c) => c.json({ ok: true }));
  app.all('/api/*', (c) => proxyApiRequest(c, config, options?.proxy));
  app.get('*', async (c) =>
    serveStatic(new URL(c.req.url).pathname, c.req.header('accept-encoding') ?? null),
  );
  return app;
}
