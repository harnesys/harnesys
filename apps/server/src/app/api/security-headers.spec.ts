import { describe, expect, test } from 'bun:test';
import { Hono } from 'hono';
import {
  applyServerSecurityHeaders,
  createServerSecurityHeadersMiddleware,
  HSTS_HEADER_VALUE,
  installServerSecurityHeaders,
} from './security-headers.ts';

describe('server security headers', () => {
  test('sets nosniff, DENY, and no-referrer on plain HTTP responses without HSTS', async () => {
    const app = new Hono();
    app.get('/api/ping', (c) => c.json({ ok: true }));
    installServerSecurityHeaders(app);

    const res = await app.fetch(new Request('http://127.0.0.1:47474/api/ping'));

    expect(res.status).toBe(200);
    expect(res.headers.get('x-content-type-options')).toBe('nosniff');
    expect(res.headers.get('x-frame-options')).toBe('DENY');
    expect(res.headers.get('referrer-policy')).toBe('no-referrer');
    expect(res.headers.get('strict-transport-security')).toBeNull();
  });

  test('adds HSTS when x-forwarded-proto is https or request URL is https', async () => {
    const app = new Hono();
    app.get('/api/ping', (c) => c.json({ ok: true }));
    installServerSecurityHeaders(app);

    const proxied = await app.fetch(
      new Request('http://127.0.0.1:47474/api/ping', {
        headers: { 'x-forwarded-proto': 'https, http' },
      }),
    );
    expect(proxied.headers.get('strict-transport-security')).toBe(HSTS_HEADER_VALUE);

    const directHttps = await app.fetch(new Request('https://harnesys.example.com/api/ping'));
    expect(directHttps.headers.get('strict-transport-security')).toBe(HSTS_HEADER_VALUE);
  });

  test('does not touch WebSocket upgrade undefined responses', async () => {
    const target = {
      fetch: async () => undefined,
    };
    installServerSecurityHeaders(target);

    const result = await (target.fetch as (req: Request) => Promise<Response | undefined>)(
      new Request('http://127.0.0.1:47474/api/terminals/s-1'),
    );
    expect(result).toBeUndefined();
  });

  test('outer preview host dispatcher installed after security headers bypasses them for preview hosts', async () => {
    const app = new Hono();
    app.get('/api/ping', (c) => c.json({ ok: true }));
    installServerSecurityHeaders(app);

    const nextFetch = app.fetch.bind(app);
    const dispatchedFetch = async (request: Request): Promise<Response> => {
      if (request.headers.get('host') === 'demo.preview.example.com') {
        return new Response('<html>preview</html>', {
          status: 200,
          headers: { 'content-type': 'text/html; charset=utf-8' },
        });
      }
      return nextFetch(request);
    };

    const previewRes = await dispatchedFetch(
      new Request('http://127.0.0.1:47474/', {
        headers: { host: 'demo.preview.example.com' },
      }),
    );
    expect(previewRes.status).toBe(200);
    expect(previewRes.headers.get('x-frame-options')).toBeNull();
    expect(previewRes.headers.get('referrer-policy')).toBeNull();

    const apiRes = await dispatchedFetch(new Request('http://127.0.0.1:47474/api/ping'));
    expect(apiRes.status).toBe(200);
    expect(apiRes.headers.get('x-frame-options')).toBe('DENY');
    expect(apiRes.headers.get('x-content-type-options')).toBe('nosniff');
    expect(apiRes.headers.get('referrer-policy')).toBe('no-referrer');
  });

  test('Hono middleware applies headers to routes and immutable error responses', async () => {
    const app = new Hono();
    app.use('*', createServerSecurityHeadersMiddleware());
    app.get('/ok', () => Response.json({ ok: true }));
    app.get('/fail', () => Response.json({ error: 'bad' }, { status: 400 }));

    const okRes = await app.fetch(
      new Request('http://127.0.0.1:47474/ok', {
        headers: { 'x-forwarded-proto': 'https' },
      }),
    );
    expect(okRes.headers.get('x-content-type-options')).toBe('nosniff');
    expect(okRes.headers.get('x-frame-options')).toBe('DENY');
    expect(okRes.headers.get('referrer-policy')).toBe('no-referrer');
    expect(okRes.headers.get('strict-transport-security')).toBe(HSTS_HEADER_VALUE);

    const failRes = await app.fetch(new Request('http://127.0.0.1:47474/fail'));
    expect(failRes.status).toBe(400);
    expect(failRes.headers.get('x-content-type-options')).toBe('nosniff');
    expect(failRes.headers.get('x-frame-options')).toBe('DENY');
    expect(failRes.headers.get('strict-transport-security')).toBeNull();
  });

  test('applyServerSecurityHeaders clones responses with immutable headers safely', () => {
    const immutable = Response.redirect('https://example.com', 302);
    const wrapped = applyServerSecurityHeaders(
      new Request('https://harnesys.example.com/old'),
      immutable,
    );
    expect(wrapped.status).toBe(302);
    expect(wrapped.headers.get('x-content-type-options')).toBe('nosniff');
    expect(wrapped.headers.get('x-frame-options')).toBe('DENY');
    expect(wrapped.headers.get('referrer-policy')).toBe('no-referrer');
    expect(wrapped.headers.get('strict-transport-security')).toBe(HSTS_HEADER_VALUE);
  });
});
