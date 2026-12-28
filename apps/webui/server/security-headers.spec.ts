import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createApp, WEB_HSTS_HEADER } from './app.ts';
import type { WebConfig } from './config.ts';
import { type ProxyFetch, type ProxyLogger, proxyPreviewRequest } from './proxy.ts';
import { createStaticHandler, WEB_CONTENT_SECURITY_POLICY } from './static.ts';

class SilentLogger implements ProxyLogger {
  write(_line: string): void {}
}

describe('webui server security headers and CSP', () => {
  let staticDir: string;
  let config: WebConfig;

  beforeEach(() => {
    staticDir = mkdtempSync(join(tmpdir(), 'harnesys-webui-headers-'));
    writeFileSync(
      join(staticDir, 'index.html'),
      '<!doctype html><html><head><script src="/theme-init.js"></script></head><body>ok</body></html>',
      'utf8',
    );
    writeFileSync(join(staticDir, 'theme-init.js'), '(() => {})();', 'utf8');
    config = {
      port: 8080,
      staticDir,
      upstreamOrigin: 'http://127.0.0.1:47474',
      previewDomain: 'preview.localhost',
    };
  });

  afterEach(() => {
    rmSync(staticDir, { recursive: true, force: true });
  });

  test('sets full CSP with worker-src self blob and no unsafe-inline scripts on SPA responses', async () => {
    const app = createApp(config);
    const res = await app.fetch(new Request('http://localhost:8080/'));

    expect(res.status).toBe(200);
    const csp = res.headers.get('content-security-policy');
    expect(csp).toBe(WEB_CONTENT_SECURITY_POLICY);
    expect(csp).toContain("default-src 'self'");
    expect(csp).toContain("script-src 'self';");
    expect(csp).not.toMatch(/script-src[^;]*'unsafe-inline'/);
    expect(csp).toContain("worker-src 'self' blob:");
    expect(csp).toContain("object-src 'none'");
    expect(csp).toContain("base-uri 'self'");
    expect(csp).toContain("frame-ancestors 'none'");
    expect(res.headers.get('x-content-type-options')).toBe('nosniff');
    expect(res.headers.get('x-frame-options')).toBe('DENY');
    expect(res.headers.get('referrer-policy')).toBe('strict-origin-when-cross-origin');
    expect(res.headers.get('strict-transport-security')).toBeNull();
  });

  test('sets HSTS only when request is HTTPS or x-forwarded-proto is https', async () => {
    const app = createApp(config);

    const httpRes = await app.fetch(new Request('http://localhost:8080/healthz'));
    expect(httpRes.status).toBe(200);
    expect(httpRes.headers.get('x-content-type-options')).toBe('nosniff');
    expect(httpRes.headers.get('x-frame-options')).toBe('DENY');
    expect(httpRes.headers.get('referrer-policy')).toBe('strict-origin-when-cross-origin');
    expect(httpRes.headers.get('strict-transport-security')).toBeNull();

    const forwardedHttps = await app.fetch(
      new Request('http://localhost:8080/healthz', {
        headers: { 'x-forwarded-proto': 'https' },
      }),
    );
    expect(forwardedHttps.headers.get('strict-transport-security')).toBe(WEB_HSTS_HEADER);

    const directHttps = await app.fetch(new Request('https://harnesys.example.com/healthz'));
    expect(directHttps.headers.get('strict-transport-security')).toBe(WEB_HSTS_HEADER);
  });

  test('applies security headers to 400, 403, 404, and 502 error responses', async () => {
    const serveStatic = createStaticHandler(staticDir);

    const badReq = await serveStatic('/%E0%A4%A', null);
    expect(badReq.status).toBe(400);
    expect(badReq.headers.get('x-content-type-options')).toBe('nosniff');
    expect(badReq.headers.get('x-frame-options')).toBe('DENY');
    expect(badReq.headers.get('content-security-policy')).toBe(WEB_CONTENT_SECURITY_POLICY);

    const traversal = await serveStatic('/../../etc/passwd', null);
    expect(traversal.status).toBe(403);
    expect(traversal.headers.get('x-content-type-options')).toBe('nosniff');
    expect(traversal.headers.get('x-frame-options')).toBe('DENY');
    expect(traversal.headers.get('content-security-policy')).toBe(WEB_CONTENT_SECURITY_POLICY);

    const failingFetch: ProxyFetch = async () => {
      throw new Error('upstream down');
    };
    const app = createApp(config, {
      proxy: { logger: new SilentLogger(), fetch: failingFetch },
    });

    const notFoundRes = await app.fetch(new Request('http://localhost:8080/missing.js'));
    expect(notFoundRes.status).toBe(404);
    expect(notFoundRes.headers.get('x-content-type-options')).toBe('nosniff');
    expect(notFoundRes.headers.get('x-frame-options')).toBe('DENY');
    expect(notFoundRes.headers.get('content-security-policy')).toBe(WEB_CONTENT_SECURITY_POLICY);

    const badGateway = await app.fetch(
      new Request('http://localhost:8080/api/health', {
        headers: { 'x-forwarded-proto': 'https' },
      }),
    );
    expect(badGateway.status).toBe(502);
    expect(badGateway.headers.get('x-content-type-options')).toBe('nosniff');
    expect(badGateway.headers.get('x-frame-options')).toBe('DENY');
    expect(badGateway.headers.get('referrer-policy')).toBe('strict-origin-when-cross-origin');
    expect(badGateway.headers.get('strict-transport-security')).toBe(WEB_HSTS_HEADER);
  });

  test('does not add webui DENY/CSP headers to preview gateway responses', async () => {
    const previewFetch: ProxyFetch = async () =>
      new Response('<html>preview</html>', {
        status: 200,
        headers: { 'content-type': 'text/html; charset=utf-8' },
      });

    const res = await proxyPreviewRequest(
      new Request('https://demo.preview.localhost/'),
      config,
      'demo.preview.localhost',
      { logger: new SilentLogger(), fetch: previewFetch },
    );

    expect(res.status).toBe(200);
    expect(res.headers.get('x-frame-options')).toBeNull();
    expect(res.headers.get('content-security-policy')).toBeNull();
  });
});
