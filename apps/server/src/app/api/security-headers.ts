import type { MiddlewareHandler } from 'hono';

export const HSTS_HEADER_VALUE = 'max-age=31536000';

export const SERVER_SECURITY_HEADERS: ReadonlyArray<readonly [string, string]> = [
  ['x-content-type-options', 'nosniff'],
  ['x-frame-options', 'DENY'],
  ['referrer-policy', 'no-referrer'],
];

type FetchFunction = (
  request: Request,
  env?: unknown,
  executionCtx?: unknown,
) => Response | undefined | Promise<Response | undefined>;

export interface SecurityHeadersTarget {
  fetch: unknown;
}

export function isHttpsRequest(request: Request): boolean {
  const forwardedProto = request.headers
    .get('x-forwarded-proto')
    ?.split(',')[0]
    ?.trim()
    .toLowerCase();
  if (forwardedProto === 'https') {
    return true;
  }
  try {
    return new URL(request.url).protocol === 'https:';
  } catch {
    return false;
  }
}

export function applyServerSecurityHeaders(request: Request, response: Response): Response {
  if (response.status === 101) {
    return response;
  }
  const entries: Array<readonly [string, string]> = [...SERVER_SECURITY_HEADERS];
  if (isHttpsRequest(request)) {
    entries.push(['strict-transport-security', HSTS_HEADER_VALUE]);
  }
  const toApply = entries.filter(([key, value]) => response.headers.get(key) !== value);
  if (toApply.length === 0) {
    return response;
  }
  try {
    for (const [key, value] of toApply) {
      response.headers.set(key, value);
    }
    return response;
  } catch {
    const headers = new Headers(response.headers);
    for (const [key, value] of toApply) {
      headers.set(key, value);
    }
    return new Response(response.body, {
      status: response.status,
      statusText: response.statusText,
      headers,
    });
  }
}

export function createServerSecurityHeadersMiddleware(): MiddlewareHandler {
  return async (c, next) => {
    await next();
    if (c.res instanceof Response) {
      c.res = applyServerSecurityHeaders(c.req.raw, c.res);
    }
  };
}

export function installServerSecurityHeaders(target: SecurityHeadersTarget): void {
  const originalFetch = target.fetch;
  if (!isFetchFunction(originalFetch)) {
    throw new Error('Server security headers require a fetch function');
  }
  target.fetch = async (request: Request, env?: unknown, executionCtx?: unknown) => {
    const response = await originalFetch(request, env, executionCtx);
    if (!(response instanceof Response)) {
      return response;
    }
    return applyServerSecurityHeaders(request, response);
  };
}

function isFetchFunction(value: unknown): value is FetchFunction {
  return typeof value === 'function';
}
