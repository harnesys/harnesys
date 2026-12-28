import { describe, expect, test } from 'bun:test';
import { ProxyRequestSchema } from './fleet.ts';

describe('ProxyRequestSchema', () => {
  test('accepts standard uppercase HTTP methods', () => {
    for (const method of ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'] as const) {
      const parsed = ProxyRequestSchema.safeParse({
        method,
        path: '/api/fleet/worker-content',
        body: null,
        contentType: 'application/json',
      });
      expect(parsed.success).toBe(true);
    }
  });

  test('rejects disallowed, lowercase, or arbitrary HTTP methods', () => {
    for (const method of ['', 'get', 'post', 'HEAD', 'OPTIONS', 'CONNECT', 'TRACE', 'FOO']) {
      const parsed = ProxyRequestSchema.safeParse({
        method,
        path: '/api/fleet/worker-content',
      });
      expect(parsed.success).toBe(false);
    }
  });
});
